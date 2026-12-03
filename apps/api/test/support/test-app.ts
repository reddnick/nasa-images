import { randomInt } from 'node:crypto';

import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../../src/app.module.js';
import { configureApp, setupSwagger } from '../../src/app.setup.js';
import { Clock } from '../../src/common/clock/clock.js';
import { PASSWORD_HASH_COST } from '../../src/modules/auth/index.js';

import { TEST_HASH_COST } from './auth-kit.js';
import { FakeClock } from './fake-clock.js';

export interface TestApp {
    readonly app: NestExpressApplication;
    readonly clock: FakeClock;
    close(): Promise<void>;
}

/**
 * The real `AppModule` through the real `configureApp`, on a fresh in-memory
 * database (vitest.config.e2e.ts sets `DATABASE_URL=:memory:`) and a clock
 * the test moves. `withDocs` adds Swagger as `main.ts` does.
 */
export async function createTestApp(options: { readonly withDocs?: boolean } = {}): Promise<TestApp> {
    const clock = new FakeClock();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Clock)
        .useValue(clock)
        .overrideProvider(PASSWORD_HASH_COST)
        .useValue(TEST_HASH_COST)
        .compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error', 'warn'] });
    configureApp(app);
    if (options.withDocs === true) setupSwagger(app);
    await app.init();
    return { app, clock, close: () => app.close() };
}

/**
 * A source address of its own for one test (`X-Forwarded-For`, trusted with
 * `TRUST_PROXY=1`), so per-source limits never leak between tests.
 */
export function newSource(): string {
    return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}
