import { z } from 'zod';

import { isDatabaseUrl, isRemoteDatabaseUrl } from '../database/database-url.js';

const booleanString = z.enum(['true', 'false']).transform(value => value === 'true');

const originList = z
    .string()
    .transform(value =>
        value
            .split(',')
            .map(origin => origin.trim())
            .filter(origin => origin.length > 0),
    )
    .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1));

/** Proxy hops: a blank value is a forgotten one, not an explicit `0`. */
const hopCount = z
    .string()
    .trim()
    .min(1, 'Must be a number of proxy hops (0 when nothing sits in front of the API).')
    .pipe(z.coerce.number<string>().int().min(0).max(10));

/** Defaults for development and test only — production must name each explicitly. */
const DEV_DATABASE_URL = 'file:data/api.sqlite';
const DEV_CORS_ORIGINS = ['http://localhost:4200'];
const DEV_TRUST_PROXY = 0;
const REQUIRED_IN_PRODUCTION = ['DATABASE_URL', 'CORS_ORIGINS', 'TRUST_PROXY'] as const;

/** The environment of `apps/api` — plan «Configuration» of `auth/accounts`. */
export const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
        PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
        // auth/accounts FR-011 (changed 2026-12-04): requests one source IP may make per minute, any API route.
        API_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(1_000_000).default(120),
        // ADR-0014: a libSQL URL — `file:…` or `:memory:` locally, `libsql://…` (Turso) remotely.
        DATABASE_URL: z
            .string()
            .trim()
            .refine(isDatabaseUrl, 'Must be :memory:, file:<path>, libsql://…, http(s)://… or ws(s)://….')
            .optional(),
        // Review of chore/deploy, 2026-12-06: how long one transaction or bounded query may take before the
        // request gets 503 database.unavailable and the client is replaced. Below Netlify's 26 s proxy timeout.
        DATABASE_TIMEOUT_MS: z.coerce.number().int().min(100).max(25_000).default(15_000),
        // ADR-0014: the token of a remote database (Turso); required in production when DATABASE_URL is remote.
        DATABASE_AUTH_TOKEN: z.string().trim().min(1).optional(),
        CORS_ORIGINS: originList.optional(),
        SESSION_COOKIE_SECURE: booleanString.default(true),
        TRUST_PROXY: hopCount.optional(),
        // Deploy 2026-12-06: the header an edge proxy puts the visitor's address in (Netlify:
        // x-nf-client-connection-ip); req.ip takes it when it holds one address. Unset: TRUST_PROXY alone.
        CLIENT_IP_HEADER: z
            .string()
            .trim()
            .regex(/^[A-Za-z0-9-]+$/, 'Must be an HTTP header name, e.g. x-nf-client-connection-ip.')
            .optional(),
        // Review of chore/deploy, 2026-12-06: the secret Netlify signs proxied requests with (X-Nf-Sign, the
        // value of its API_SIGNATURE_TOKEN variable); CLIENT_IP_HEADER is trusted only on requests it verifies.
        EDGE_SIGNATURE_SECRET: z.string().trim().min(32, 'Must be at least 32 characters.').optional(),
        // Security review of the API half, 2026-12-04: pushes one account may make per sliding minute.
        SYNC_PUSHES_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(60),
        // platform/pwa plan «Configuration» (FR-011): the image proxy's upstream timeout, largest image and per-IP rate.
        IMAGE_ASSETS_TIMEOUT_MS: z.coerce.number().int().min(1).max(60_000).default(15_000),
        IMAGE_ASSETS_MAX_BYTES: z.coerce
            .number()
            .int()
            .min(1024)
            .max(50 * 1024 * 1024)
            .default(20 * 1024 * 1024),
        IMAGE_ASSETS_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(120),
        // Review of feat/platform-pwa, 2026-12-05: image fetches in flight at once, in all and per source IP —
        // each may hold up to IMAGE_ASSETS_MAX_BYTES in memory (pwa plan «Configuration»).
        IMAGE_ASSETS_MAX_IN_FLIGHT: z.coerce.number().int().min(1).max(256).default(16),
        IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP: z.coerce.number().int().min(1).max(32).default(4),
    })
    .superRefine((env, ctx) => {
        if (env.NODE_ENV !== 'production') return;
        // A production API on a guessed database file, the dev web origin or a
        // guessed proxy hop count would start and quietly misbehave — with the
        // wrong hops every client shares one req.ip and its FR-011 limits (or
        // spoofs its own through X-Forwarded-For); refuse to boot instead.
        for (const key of REQUIRED_IN_PRODUCTION) {
            if (env[key] === undefined) {
                ctx.addIssue({ code: 'custom', path: [key], message: 'Required when NODE_ENV=production.' });
            }
        }
        // The header without the secret would never be trusted, the secret without the header never used:
        // one of them is missing, and the per-IP limits would quietly key on the proxy.
        if (env.CLIENT_IP_HEADER !== undefined && env.EDGE_SIGNATURE_SECRET === undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['EDGE_SIGNATURE_SECRET'],
                message: 'Required when CLIENT_IP_HEADER is set and NODE_ENV=production.',
            });
        }
        if (env.EDGE_SIGNATURE_SECRET !== undefined && env.CLIENT_IP_HEADER === undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['CLIENT_IP_HEADER'],
                message: 'Required when EDGE_SIGNATURE_SECRET is set and NODE_ENV=production.',
            });
        }
        if (env.DATABASE_URL !== undefined && isRemoteDatabaseUrl(env.DATABASE_URL) && !env.DATABASE_AUTH_TOKEN) {
            ctx.addIssue({
                code: 'custom',
                path: ['DATABASE_AUTH_TOKEN'],
                message: 'Required when DATABASE_URL is remote and NODE_ENV=production.',
            });
        }
    })
    .transform(env => ({
        ...env,
        DATABASE_URL: env.DATABASE_URL ?? DEV_DATABASE_URL,
        CORS_ORIGINS: env.CORS_ORIGINS ?? DEV_CORS_ORIGINS,
        TRUST_PROXY: env.TRUST_PROXY ?? DEV_TRUST_PROXY,
    }));

export type Env = z.infer<typeof envSchema>;

/** Parses the environment or throws one readable error listing every bad variable. */
export function parseEnv(raw: Record<string, unknown>): Env {
    const result = envSchema.safeParse(raw);
    if (result.success) return result.data;
    const lines = result.error.issues.map(issue => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
}
