import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { Clock } from '../../common/clock/clock.js';

import { AccountRepository } from './account.repository.js';
import type { AuthContext, StartedSession } from './auth-context.js';
import {
    SESSION_IDLE_TTL_MS,
    SESSION_MAX_TTL_MS,
    SESSION_SWEEP_INTERVAL_MS,
    SESSION_TOUCH_INTERVAL_MS,
} from './auth.constants.js';
import { AuthErrors } from './auth.errors.js';
import type { SignInInput } from './auth.schemas.js';
import { CredentialCheck } from './credential-check.js';
import { AttemptLimiter } from './limits/attempt-limiter.js';
import { issueSessionToken, parseSessionCookie } from './session-cookie.js';
import { SessionRepository } from './session.repository.js';

/** FR-008: 14 days after the last use, never later than 90 days after sign-in. */
function expiryOf(createdAt: Date, lastUsedAt: Date): Date {
    return new Date(Math.min(lastUsedAt.getTime() + SESSION_IDLE_TTL_MS, createdAt.getTime() + SESSION_MAX_TTL_MS));
}

/** Sign-in, the session check behind every guarded route, sign-out. */
@Injectable()
export class SessionService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(SessionService.name);
    private sweepTimer: NodeJS.Timeout | undefined;

    constructor(
        private readonly accounts: AccountRepository,
        private readonly sessions: SessionRepository,
        private readonly credentials: CredentialCheck,
        private readonly limiter: AttemptLimiter,
        private readonly clock: Clock,
    ) {}

    onModuleInit(): void {
        this.sweepTimer = setInterval(() => {
            this.sweepExpired().catch((error: unknown) =>
                this.logger.error(`Session sweep failed: ${error instanceof Error ? error.name : 'unknown'}`),
            );
        }, SESSION_SWEEP_INTERVAL_MS);
        this.sweepTimer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.sweepTimer);
    }

    /**
     * FR-007: signs this device in. `source` is the request's address for the
     * per-source limit (FR-011); `currentCookie`, if any, is the session the
     * device already holds, which ends.
     */
    async signIn(input: SignInInput, source: string, currentCookie?: string): Promise<StartedSession> {
        const sourceGate = this.limiter.checkSignInSource(source);
        if (!sourceGate.allowed) {
            this.logger.warn('Sign-in refused: per-source limit');
            throw AuthErrors.tooManyAttempts(sourceGate.retryAfterMs);
        }
        const verified = await this.credentials.verify(input.email, input.password);
        if (!verified) {
            this.limiter.recordFailedSignIn(source);
            this.logger.log('Sign-in failed');
            throw AuthErrors.invalidCredentials();
        }
        const now = this.clock.now();
        await this.accounts.recordSignIn(verified.id, now);
        await this.signOut(currentCookie);
        const cookieValue = await this.start(verified.id, now);
        const account = (await this.accounts.findById(verified.id)) ?? verified;
        this.logger.debug(`Signed in: account ${account.id}`);
        return { account, cookieValue };
    }

    /** Creates a session for the account and returns the cookie value that proves it. */
    async start(accountId: string, now: Date): Promise<string> {
        const issued = issueSessionToken(accountId);
        await this.sessions.create({
            tokenHash: issued.tokenHash,
            accountId,
            createdAt: now,
            lastUsedAt: now,
            expiresAt: expiryOf(now, now),
        });
        return issued.cookieValue;
    }

    /**
     * The account and session a cookie proves, or the reason it does not:
     * not signed in, session ended or expired, account no longer exists
     * (FR-010, FR-022, sync FR-024). Moves the idle expiry at most once a minute.
     */
    async authenticate(cookieValue: string | undefined): Promise<AuthContext> {
        const parsed = parseSessionCookie(cookieValue);
        if (!parsed) throw AuthErrors.notSignedIn();
        const now = this.clock.now();
        const session = await this.sessions.findByTokenHash(parsed.tokenHash);
        const isLive = session !== null && session.accountId === parsed.accountId && !session.isExpiredAt(now);
        const account = isLive ? await this.accounts.findById(session.accountId) : null;
        if (!session || !isLive || !account) {
            if (session?.isExpiredAt(now)) await this.sessions.delete(session.tokenHash);
            const owner = account ?? (await this.accounts.findById(parsed.accountId));
            throw owner ? AuthErrors.sessionExpired() : AuthErrors.accountDeleted();
        }
        if (now.getTime() - session.lastUsedAt.getTime() >= SESSION_TOUCH_INTERVAL_MS) {
            await this.sessions.touch(session.tokenHash, now, expiryOf(session.createdAt, now));
        }
        return { account, session };
    }

    /** FR-010: ends the session the cookie names, if there is one. Never fails for a missing session. */
    async signOut(cookieValue: string | undefined): Promise<void> {
        const parsed = parseSessionCookie(cookieValue);
        if (parsed) await this.sessions.delete(parsed.tokenHash);
    }

    /** FR-013: every session of the account except this one ends at once. */
    async signOutOthers(context: AuthContext): Promise<number> {
        const ended = await this.sessions.deleteOthers(context.account.id, context.session.tokenHash);
        this.logger.log(`Signed out ${ended} other session(s) of account ${context.account.id}`);
        return ended;
    }

    /** FR-008: deletes the rows whose expiry has passed. */
    async sweepExpired(): Promise<number> {
        const swept = await this.sessions.deleteExpired(this.clock.now());
        if (swept > 0) this.logger.log(`Swept ${swept} expired session(s)`);
        return swept;
    }
}
