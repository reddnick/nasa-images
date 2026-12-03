import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { Clock } from '../../common/clock/clock.js';

import { AccountEntity } from './account.entity.js';
import { AccountRepository } from './account.repository.js';
import type { AuthContext, StartedSession } from './auth-context.js';
import { AuthErrors } from './auth.errors.js';
import type { ChangePasswordInput, DeleteAccountInput, SignUpInput } from './auth.schemas.js';
import { CredentialCheck } from './credential-check.js';
import { AttemptLimiter } from './limits/attempt-limiter.js';
import { PasswordHasher } from './passwords/password-hasher.js';
import { isCommonPassword } from './passwords/password-policy.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';

/** Sign-up, the signed-in account, password change and deletion. */
@Injectable()
export class AccountService {
    private readonly logger = new Logger(AccountService.name);

    constructor(
        private readonly accounts: AccountRepository,
        private readonly sessions: SessionRepository,
        private readonly sessionService: SessionService,
        private readonly credentials: CredentialCheck,
        private readonly hasher: PasswordHasher,
        private readonly limiter: AttemptLimiter,
        private readonly clock: Clock,
    ) {}

    /**
     * FR-001–FR-004: creates the account and signs this device in. A refused
     * common password is not a sign-up and is not counted (FR-003); the
     * password is hashed before the insert so a registered email answers as
     * slowly as a new one (FR-019).
     */
    async signUp(input: SignUpInput, source: string, currentCookie?: string): Promise<StartedSession> {
        if (isCommonPassword(input.password)) throw AuthErrors.passwordTooCommon('password');
        const gate = this.limiter.takeSignUp(source);
        if (!gate.allowed) {
            this.logger.warn('Sign-up refused: per-source limit');
            throw AuthErrors.tooManyAttempts(gate.retryAfterMs);
        }
        const passwordHash = await this.hasher.hash(input.password);
        const now = this.clock.now();
        const account = await this.accounts.create({
            id: randomUUID(),
            email: input.email,
            passwordHash,
            createdAt: now,
        });
        if (!account) {
            this.logger.log('Sign-up refused');
            throw AuthErrors.signUpRefused();
        }
        await this.sessionService.signOut(currentCookie);
        const cookieValue = await this.sessionService.start(account.id, now);
        this.logger.log(`Account created: ${account.id}`);
        return { account, cookieValue };
    }

    me(context: AuthContext): AccountEntity {
        return context.account;
    }

    /** FR-015: needs the current password (counted by FR-011); ends every other session. */
    async changePassword(context: AuthContext, input: ChangePasswordInput): Promise<void> {
        if (isCommonPassword(input.newPassword)) throw AuthErrors.passwordTooCommon('newPassword');
        const { account, session } = context;
        const verified = await this.credentials.verify(account.email, input.currentPassword);
        if (!verified) throw AuthErrors.wrongPassword();
        await this.accounts.updatePasswordHash(account.id, await this.hasher.hash(input.newPassword));
        const ended = await this.sessions.deleteOthers(account.id, session.tokenHash);
        this.logger.log(`Password changed: account ${account.id}, ${ended} other session(s) ended`);
    }

    /**
     * FR-016, FR-017: erases the account, its sessions and (by cascade) its
     * synced data. Confirmed by the password, or — "forgot your password?",
     * changed 2026-12-03 — by the account's email from this signed-in device.
     */
    async deleteAccount(context: AuthContext, input: DeleteAccountInput): Promise<void> {
        const { account } = context;
        if (input.confirmation === 'password') {
            const verified = await this.credentials.verify(account.email, input.password);
            if (!verified) throw AuthErrors.wrongPassword();
        } else if (input.email !== account.email) {
            throw AuthErrors.emailMismatch();
        }
        await this.accounts.delete(account.id);
        this.logger.log(`Account deleted: ${account.id}, confirmed by ${input.confirmation}`);
    }
}
