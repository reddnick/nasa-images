import { randomInt } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../../src/app.module.js';
import { APP_OPTIONS, configureApp, setupSwagger } from '../../src/app.setup.js';
import { Clock } from '../../src/common/clock/clock.js';
import { AppConfig } from '../../src/config/app.config.js';
import type { Env } from '../../src/config/env.schema.js';
import { PASSWORD_HASH_COST } from '../../src/modules/auth/index.js';
import {
    IMAGE_ASSET_IN_FLIGHT_LIMITS,
    IMAGE_ASSETS_LIMIT,
    type InFlightLimits,
    NasaAssetSource,
} from '../../src/modules/image-assets/index.js';
import { SYNC_DATA_VERSIONS, SYNC_PUSH_LIMIT, type SyncDataVersions } from '../../src/modules/sync/index.js';

import { TEST_HASH_COST } from './auth-kit.js';
import { FakeClock } from './fake-clock.js';
import { UnreachableNasaAssetSource } from './fake-nasa-asset-source.js';

export interface TestApp {
    readonly app: NestExpressApplication;
    readonly clock: FakeClock;
    close(): Promise<void>;
}

/** The test configuration with what a test asks to change. */
class OverriddenAppConfig extends AppConfig {
    constructor(
        config: ConfigService<Env, true>,
        private readonly options: TestAppOptions,
        private readonly databaseFile: string,
    ) {
        super(config);
    }

    override get databaseUrl(): string {
        return `file:${this.databaseFile}`;
    }

    override get nodeEnv(): Env['NODE_ENV'] {
        return this.options.asProduction === true ? 'production' : super.nodeEnv;
    }

    override get apiRequestsPerMinute(): number {
        return this.options.requestsPerMinute ?? super.apiRequestsPerMinute;
    }

    override get clientIpHeader(): string | undefined {
        return this.options.clientIpHeader ?? super.clientIpHeader;
    }

    override get edgeSignatureSecret(): string | undefined {
        return this.options.edgeSignatureSecret ?? super.edgeSignatureSecret;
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
    /** The general throttle's rate (the e2e env raises it so suites never meet it). */
    readonly requestsPerMinute?: number;
    /** `CLIENT_IP_HEADER`: the header an edge proxy puts the visitor's address in (e.g. Netlify's). */
    readonly clientIpHeader?: string;
    /** `EDGE_SIGNATURE_SECRET`: the header is trusted only on requests Netlify signed with it. */
    readonly edgeSignatureSecret?: string;
    /** Stands in for the NASA asset host; without it, a source that fails the test if asked is wired. */
    readonly nasaAssetSource?: NasaAssetSource;
    /** Image saves one source IP may make per minute (`IMAGE_ASSETS_PER_MINUTE`). */
    readonly imageAssetsPerMinute?: number;
    /** Image fetches in flight at once, in all and per IP (`IMAGE_ASSETS_MAX_IN_FLIGHT`, `…_PER_IP`). */
    readonly imageAssetsInFlight?: InFlightLimits;
}

/**
 * The real `AppModule` through the real `configureApp`, on a fresh database
 * file of its own and a clock the test moves. A file, not `:memory:`: libSQL
 * gives an in-memory database one connection, which a sync transaction holds
 * while other requests of the same suite run (ADR-0014).
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
    const clock = new FakeClock();
    const databaseDir = mkdtempSync(join(tmpdir(), 'api-e2e-'));
    let builder = Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Clock)
        .useValue(clock)
        .overrideProvider(PASSWORD_HASH_COST)
        .useValue(TEST_HASH_COST)
        .overrideProvider(AppConfig)
        .useFactory({
            factory: (config: ConfigService<Env, true>) =>
                new OverriddenAppConfig(config, options, join(databaseDir, 'api.sqlite')),
            inject: [ConfigService],
        });
    if (options.syncVersions !== undefined) {
        builder = builder.overrideProvider(SYNC_DATA_VERSIONS).useValue(options.syncVersions);
    }
    if (options.syncPushesPerMinute !== undefined) {
        builder = builder.overrideProvider(SYNC_PUSH_LIMIT).useValue(options.syncPushesPerMinute);
    }
    // No e2e suite ever reaches the real NASA host.
    builder = builder
        .overrideProvider(NasaAssetSource)
        .useValue(options.nasaAssetSource ?? new UnreachableNasaAssetSource());
    if (options.imageAssetsPerMinute !== undefined) {
        builder = builder.overrideProvider(IMAGE_ASSETS_LIMIT).useValue(options.imageAssetsPerMinute);
    }
    if (options.imageAssetsInFlight !== undefined) {
        builder = builder.overrideProvider(IMAGE_ASSET_IN_FLIGHT_LIMITS).useValue(options.imageAssetsInFlight);
    }
    const moduleRef = await builder.compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({ ...APP_OPTIONS, logger: ['error', 'warn'] });
    configureApp(app);
    if (options.withDocs === true) setupSwagger(app);
    await app.init();
    return {
        app,
        clock,
        close: async () => {
            await app.close();
            rmSync(databaseDir, { recursive: true, force: true });
        },
    };
}

/**
 * A source address of its own for one test (`X-Forwarded-For`, trusted with
 * `TRUST_PROXY=1`), so per-source limits never leak between tests.
 */
export function newSource(): string {
    return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}
