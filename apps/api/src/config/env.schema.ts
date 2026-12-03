import { z } from 'zod';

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

/** Defaults for development and test only — production must name both explicitly. */
const DEV_DATABASE_URL = 'data/api.sqlite';
const DEV_CORS_ORIGINS = ['http://localhost:4200'];
const REQUIRED_IN_PRODUCTION = ['DATABASE_URL', 'CORS_ORIGINS'] as const;

/** The environment of `apps/api` — plan «Configuration» of `auth/accounts`. */
export const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
        PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
        DATABASE_URL: z.string().min(1).optional(),
        CORS_ORIGINS: originList.optional(),
        SESSION_COOKIE_SECURE: booleanString.default(true),
        TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    })
    .superRefine((env, ctx) => {
        if (env.NODE_ENV !== 'production') return;
        // A production API on a guessed database file or the dev web origin
        // would start and quietly misbehave; refuse to boot instead.
        for (const key of REQUIRED_IN_PRODUCTION) {
            if (env[key] === undefined) {
                ctx.addIssue({ code: 'custom', path: [key], message: 'Required when NODE_ENV=production.' });
            }
        }
    })
    .transform(env => ({
        ...env,
        DATABASE_URL: env.DATABASE_URL ?? DEV_DATABASE_URL,
        CORS_ORIGINS: env.CORS_ORIGINS ?? DEV_CORS_ORIGINS,
    }));

export type Env = z.infer<typeof envSchema>;

/** Parses the environment or throws one readable error listing every bad variable. */
export function parseEnv(raw: Record<string, unknown>): Env {
    const result = envSchema.safeParse(raw);
    if (result.success) return result.data;
    const lines = result.error.issues.map(issue => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
}
