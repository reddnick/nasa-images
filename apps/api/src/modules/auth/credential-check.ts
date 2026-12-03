import { randomBytes } from 'node:crypto';

import { Injectable, OnModuleInit } from '@nestjs/common';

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
        try {
            const account = await this.accounts.findByEmail(email);
            const stored = account?.passwordHash ?? (await this.dummy());
            const isMatch = (await this.hasher.verify(password, stored)) && account !== null;
            this.limiter.endPasswordCheck(email, isMatch);
            if (!isMatch || !account) return null;
            if (this.hasher.needsRehash(account.passwordHash)) {
                await this.accounts.updatePasswordHash(account.id, await this.hasher.hash(password));
            }
            return account;
        } catch (error) {
            this.limiter.cancelPasswordCheck(email);
            throw error;
        }
    }

    private dummy(): Promise<string> {
        this.dummyHash ??= this.hasher.hash(randomBytes(16).toString('base64url'));
        return this.dummyHash;
    }
}
