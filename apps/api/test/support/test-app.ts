import { randomInt } from 'node:crypto';

import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../../src/app.module.js';
import { configureApp, setupSwagger } from '../../src/app.setup.js';
import { Clock } from '../../src/common/clock/clock.js';
import { AppConfig } from '../../src/config/app.config.js';
import type { Env } from '../../src/config/env.schema.js';
import { PASSWORD_HASH_COST } from '../../src/modules/auth/index.js';
import { SYNC_DATA_VERSIONS, SYNC_PUSH_LIMIT, type SyncDataVersions } from '../../src/modules/sync/index.js';

import { TEST_HASH_COST } from './auth-kit.js';
import { FakeClock } from './fake-clock.js';

export interface TestApp {
    readonly app: NestExpressApplication;
    readonly clock: FakeClock;
    close(): Promise<void>;
}

/** The test configuration, except that it reports `NODE_ENV=production`. */
class ProductionAppConfig extends AppConfig {
    override get nodeEnv(): Env['NODE_ENV'] {
        return 'production';
    }
}

export interface TestAppOptions {
    /** Call `setupSwagger` as `main.ts` does. */
    readonly withDocs?: boolean;
    /** Report `NODE_ENV=production` to the app; the rest of the test env is unchanged. */
    readonly asProduction?: boolean;
    /** The sync data versions the server speaks and answers (FR-026). */
    readonly syncVersions?: SyncDataVersions;
    /** Pushes one account may make per minute (`SYNC_PUSHES_PER_MINUTE`). */
    readonly syncPushesPerMinute?: number;
}

/**
 * The real `AppModule` through the real `configureApp`, on a fresh in-memory
 * database (vitest.config.e2e.ts sets `DATABASE_URL=:memory:`) and a clock
 * the test moves.
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
    const clock = new FakeClock();
    let builder = Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Clock)
        .useValue(clock)
        .overrideProvider(PASSWORD_HASH_COST)
        .useValue(TEST_HASH_COST);
    if (options.asProduction === true) {
        builder = builder.overrideProvider(AppConfig).useFactory({
            factory: (config: ConfigService<Env, true>) => new ProductionAppConfig(config),
            inject: [ConfigService],
        });
    }
    if (options.syncVersions !== undefined) {
        builder = builder.overrideProvider(SYNC_DATA_VERSIONS).useValue(options.syncVersions);
    }
    if (options.syncPushesPerMinute !== undefined) {
        builder = builder.overrideProvider(SYNC_PUSH_LIMIT).useValue(options.syncPushesPerMinute);
    }
    const moduleRef = await builder.compile();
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
