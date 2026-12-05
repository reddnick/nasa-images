import { apiErrorBodySchema, apiFieldIssueSchema, apiRetryDetailsSchema } from './api-error.schemas';

describe('API error envelope checks (auth/accounts plan «API contract»)', () => {
    it('reads { error: { code, message, details? } } and leaves unknown fields out', () => {
        const body = { error: { code: 'auth.invalid', message: 'No', details: [1], extra: true }, trace: 'x' };
        expect(apiErrorBodySchema.safeParse(body)).toEqual({
            success: true,
            data: { error: { code: 'auth.invalid', message: 'No', details: [1] } },
        });
        expect(apiErrorBodySchema.safeParse({ error: { code: 'a', message: '' } }).data).toEqual({
            error: { code: 'a', message: '' },
        });
    });

    it.each([null, 'error', [], { error: null }, { error: { code: '', message: 'x' } }, { error: { code: 'a' } }])(
        'refuses %j, saying where, never what',
        body => {
            const parsed = apiErrorBodySchema.safeParse(body);
            expect(parsed.success).toBe(false);
            expect(parsed.success ? null : parsed.error.path).toMatch(/^error/);
        },
    );

    it('reads a field issue and the retry wait, and refuses what is not one', () => {
        expect(apiFieldIssueSchema.safeParse({ path: 'email', message: 'Taken', more: 1 }).data).toEqual({
            path: 'email',
            message: 'Taken',
        });
        expect(apiFieldIssueSchema.safeParse({ path: 3, message: 'x' }).success).toBe(false);
        expect(apiRetryDetailsSchema.safeParse({ retryAfterSeconds: 30 }).data).toEqual({ retryAfterSeconds: 30 });
        for (const seconds of [-1, 1.5, Number.POSITIVE_INFINITY, '30']) {
            expect(apiRetryDetailsSchema.safeParse({ retryAfterSeconds: seconds }).success).toBe(false);
        }
    });
});
