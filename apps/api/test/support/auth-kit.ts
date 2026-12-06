import { type AppDatabase, openDatabase } from '../../src/database/database.js';
import { AccountRepository } from '../../src/modules/auth/account.repository.js';
import { AccountService } from '../../src/modules/auth/account.service.js';
import { CredentialCheck } from '../../src/modules/auth/credential-check.js';
import { AttemptLimiter } from '../../src/modules/auth/limits/attempt-limiter.js';
import { PasswordHasher, type ScryptCost } from '../../src/modules/auth/passwords/password-hasher.js';
import { SessionRepository } from '../../src/modules/auth/session.repository.js';
import { SessionService } from '../../src/modules/auth/session.service.js';

import { FakeClock } from './fake-clock.js';

/** A cheap scrypt cost for tests; production uses DEFAULT_SCRYPT_COST (ADR-0008). */
export const TEST_HASH_COST: ScryptCost = { N: 2 ** 10, r: 8, p: 1 };

export interface AuthKit {
    readonly clock: FakeClock;
    /** The raw database, for tests that need to make a write fail. */
    readonly db: AppDatabase;
    readonly accounts: AccountRepository;
    readonly sessions: SessionRepository;
    readonly hasher: PasswordHasher;
    readonly limiter: AttemptLimiter;
    readonly credentials: CredentialCheck;
    readonly sessionService: SessionService;
    readonly accountService: AccountService;
}

/** The auth building blocks wired by hand on a fresh in-memory database — for unit tests. */
export async function createAuthKit(): Promise<AuthKit> {
    const clock = new FakeClock();
    const db = await openDatabase(':memory:');
    const accounts = new AccountRepository(db);
    const sessions = new SessionRepository(db);
    const hasher = new PasswordHasher(TEST_HASH_COST);
    const limiter = new AttemptLimiter(clock);
    const credentials = new CredentialCheck(hasher, limiter, accounts);
    await credentials.onModuleInit();
    const sessionService = new SessionService(accounts, sessions, credentials, limiter, clock);
    const accountService = new AccountService(accounts, sessionService, credentials, hasher, limiter, clock);
    return { clock, db, accounts, sessions, hasher, limiter, credentials, sessionService, accountService };
}

/** Resolves to the error a promise rejects with, or fails the test if it resolves. */
export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
        () => {
            throw new Error('expected the promise to reject');
        },
        (reason: unknown) => reason,
    );
}
