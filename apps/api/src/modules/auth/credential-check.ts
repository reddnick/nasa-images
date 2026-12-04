import { randomBytes } from 'node:crypto';

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { AccountEntity } from './account.entity.js';
import { AccountRepository } from './account.repository.js';
import { AuthErrors } from './auth.errors.js';
import { AttemptLimiter } from './limits/attempt-limiter.js';
import { PasswordHasher } from './passwords/password-hasher.js';

/**
 * The one password check behind sign-in, password change and deletion:
 * gated by the per-email pause (FR-011), equally slow for an unknown email
 * and a wrong password (FR-012).
 */
@Injectable()
export class CredentialCheck implements OnModuleInit {
    private readonly logger = new Logger(CredentialCheck.name);
    private dummyHash: Promise<string> | undefined;

    constructor(
        private readonly hasher: PasswordHasher,
        private readonly limiter: AttemptLimiter,
        private readonly accounts: AccountRepository,
    ) {}

    /** A hash of a random secret, made once, verified against when the email is unknown. */
    onModuleInit(): Promise<void> {
        this.dummyHash = this.hasher.hash(randomBytes(16).toString('base64url'));
        return this.dummyHash.then(() => undefined);
    }

    /**
     * The account when `password` is its password; `null` for a wrong
     * password or an unknown email alike. Throws `auth.too-many-attempts`
     * while the email is paused.
     */
    async verify(email: string, password: string): Promise<AccountEntity | null> {
        const gate = this.limiter.beginPasswordCheck(email);
        if (!gate.allowed) throw AuthErrors.tooManyAttempts(gate.retryAfterMs);
        let account: AccountEntity | null;
        try {
            account = await this.accounts.findByEmail(email);
            const stored = account?.passwordHash ?? (await this.dummy());
            const isMatch = (await this.hasher.verify(password, stored)) && account !== null;
            this.limiter.endPasswordCheck(email, isMatch);
            if (!isMatch || !account) return null;
        } catch (error) {
            this.limiter.cancelPasswordCheck(email);
            throw error;
        }
        await this.rehashIfOutdated(account, password);
        return account;
    }

    /**
     * ADR-0008: a password stored with an older cost is rehashed after a
     * successful check — best effort: a failure is logged (account id and
     * error class only) and never changes the check's result.
     */
    private async rehashIfOutdated(account: AccountEntity, password: string): Promise<void> {
        if (!this.hasher.needsRehash(account.passwordHash)) return;
        try {
            await this.accounts.updatePasswordHash(account.id, await this.hasher.hash(password));
        } catch (error) {
            const kind = error instanceof Error ? error.name : 'unknown';
            this.logger.warn(`Password rehash failed for account ${account.id}: ${kind}; the old hash stays`);
        }
    }

    private dummy(): Promise<string> {
        this.dummyHash ??= this.hasher.hash(randomBytes(16).toString('base64url'));
        return this.dummyHash;
    }
}
