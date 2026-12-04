import { Module } from '@nestjs/common';

import { AccountRepository } from './account.repository.js';
import { AccountService } from './account.service.js';
import { AccountsController } from './accounts.controller.js';
import { CredentialCheck } from './credential-check.js';
import { AttemptLimiter } from './limits/attempt-limiter.js';
import { DEFAULT_SCRYPT_COST, PASSWORD_HASH_COST, PasswordHasher } from './passwords/password-hasher.js';
import { SessionCookieJar } from './session-cookie-jar.js';
import { SessionGuard } from './session.guard.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import { SessionsController } from './sessions.controller.js';

@Module({
    controllers: [AccountsController, SessionsController],
    providers: [
        { provide: PASSWORD_HASH_COST, useValue: DEFAULT_SCRYPT_COST },
        PasswordHasher,
        AttemptLimiter,
        AccountRepository,
        SessionRepository,
        CredentialCheck,
        SessionService,
        AccountService,
        SessionCookieJar,
        SessionGuard,
    ],
    // What other domains need to guard their routes (sync/user-data).
    exports: [SessionService, SessionCookieJar, SessionGuard],
})
export class AuthModule {}
