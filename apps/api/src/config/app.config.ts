import { Global, Injectable, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { type Env, parseEnv } from './env.schema.js';

/** Typed, validated configuration — the only reader of the environment. */
@Injectable()
export class AppConfig {
    constructor(private readonly config: ConfigService<Env, true>) {}

    get nodeEnv(): Env['NODE_ENV'] {
        return this.config.get('NODE_ENV', { infer: true });
    }

    get port(): number {
        return this.config.get('PORT', { infer: true });
    }

    /** The general throttle: requests one source IP may make per minute (FR-011). */
    get apiRequestsPerMinute(): number {
        return this.config.get('API_REQUESTS_PER_MINUTE', { infer: true });
    }

    get databaseUrl(): string {
        return this.config.get('DATABASE_URL', { infer: true });
    }

    /** The token of a remote database (Turso); absent for a local file (ADR-0014). */
    get databaseAuthToken(): string | undefined {
        return this.config.get('DATABASE_AUTH_TOKEN', { infer: true });
    }

    /** Deadline of one transaction or bounded query, in ms (review of chore/deploy, 2026-12-06). */
    get databaseTimeoutMs(): number {
        return this.config.get('DATABASE_TIMEOUT_MS', { infer: true });
    }

    get corsOrigins(): readonly string[] {
        return this.config.get('CORS_ORIGINS', { infer: true });
    }

    get isSessionCookieSecure(): boolean {
        return this.config.get('SESSION_COOKIE_SECURE', { infer: true });
    }

    get trustProxyHops(): number {
        return this.config.get('TRUST_PROXY', { infer: true });
    }

    /** The header an edge proxy names the visitor's address in (e.g. Netlify's); absent: `TRUST_PROXY` alone. */
    get clientIpHeader(): string | undefined {
        return this.config.get('CLIENT_IP_HEADER', { infer: true });
    }

    /** The secret Netlify signs proxied requests with; the header above is trusted only on those. */
    get edgeSignatureSecret(): string | undefined {
        return this.config.get('EDGE_SIGNATURE_SECRET', { infer: true });
    }

    get syncPushesPerMinute(): number {
        return this.config.get('SYNC_PUSHES_PER_MINUTE', { infer: true });
    }

    /** The image proxy: how long one upstream fetch may take, in ms (platform/pwa FR-011). */
    get imageAssetsTimeoutMs(): number {
        return this.config.get('IMAGE_ASSETS_TIMEOUT_MS', { infer: true });
    }

    /** The image proxy: the largest image passed through, in bytes. */
    get imageAssetsMaxBytes(): number {
        return this.config.get('IMAGE_ASSETS_MAX_BYTES', { infer: true });
    }

    /** The image proxy: image saves one source IP may make per minute, on top of the general throttle. */
    get imageAssetsPerMinute(): number {
        return this.config.get('IMAGE_ASSETS_PER_MINUTE', { infer: true });
    }

    /** The image proxy: upstream fetches in flight at once, from every source together. */
    get imageAssetsMaxInFlight(): number {
        return this.config.get('IMAGE_ASSETS_MAX_IN_FLIGHT', { infer: true });
    }

    /** The image proxy: upstream fetches in flight at once for one source IP. */
    get imageAssetsMaxInFlightPerIp(): number {
        return this.config.get('IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP', { infer: true });
    }
}

@Global()
@Module({
    imports: [ConfigModule.forRoot({ validate: parseEnv })],
    providers: [AppConfig],
    exports: [AppConfig],
})
export class AppConfigModule {}
