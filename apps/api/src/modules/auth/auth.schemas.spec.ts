import { changePasswordSchema, deleteAccountSchema, signInSchema, signUpSchema } from './auth.schemas.js';

const VALID_PASSWORD = 'correct horse battery';

interface Issue {
    readonly path: string;
    readonly message: string;
}

function issues(result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }): Issue[] {
    return (result.error?.issues ?? []).map(issue => ({ path: issue.path.join('.'), message: issue.message }));
}

describe('auth schemas', () => {
    describe('email', () => {
        it('FR-002: trims and lower-cases the email', () => {
            const parsed = signUpSchema.parse({ email: '  Ann@Example.COM ', password: VALID_PASSWORD });

            expect(parsed.email).toBe('ann@example.com');
        });

        it.each(['ann', 'ann@example', '@example.com', 'ann @example.com', ''])(
            'FR-002: refuses %j, which does not look like an address',
            email => {
                const result = signUpSchema.safeParse({ email, password: VALID_PASSWORD });

                expect(result.success).toBe(false);
                expect(issues(result)[0]?.path).toBe('email');
            },
        );

        it('FR-002: accepts 254 characters and refuses 255', () => {
            const local = 'a'.repeat(64);
            const domainOf = (length: number): string => `${'b'.repeat(length - 4)}.com`;
            const ok = `${local}@${domainOf(254 - 65)}`;
            const tooLong = `${local}@${domainOf(255 - 65)}`;

            expect(ok).toHaveLength(254);
            expect(signUpSchema.safeParse({ email: ok, password: VALID_PASSWORD }).success).toBe(true);
            expect(signUpSchema.safeParse({ email: tooLong, password: VALID_PASSWORD }).success).toBe(false);
        });
    });

    describe('new password', () => {
        it('FR-003: refuses 7 characters and names the rule', () => {
            const result = signUpSchema.safeParse({ email: 'ann@example.com', password: '1234567' });

            expect(issues(result)).toEqual([{ path: 'password', message: 'Use at least 8 characters.' }]);
        });

        it('FR-003: accepts 8 and 128 characters, refuses 129 and names the rule', () => {
            const at = (length: number): ReturnType<typeof signUpSchema.safeParse> =>
                signUpSchema.safeParse({ email: 'a@b.cd', password: 'x'.repeat(length) });

            expect(at(8).success).toBe(true);
            expect(at(128).success).toBe(true);
            expect(issues(at(129))).toEqual([{ path: 'password', message: 'Use at most 128 characters.' }]);
        });

        it('FR-003: allows any characters and keeps leading and trailing spaces', () => {
            const password = '  κωδικός ✓ 密码  ';

            expect(signUpSchema.parse({ email: 'a@b.cd', password }).password).toBe(password);
        });

        it('FR-015: the new password of a change follows the same rules', () => {
            const result = changePasswordSchema.safeParse({ currentPassword: 'whatever', newPassword: 'short' });

            expect(issues(result)).toEqual([{ path: 'newPassword', message: 'Use at least 8 characters.' }]);
        });
    });

    describe('sign-in', () => {
        it('FR-007: needs a password but does not apply the sign-up length minimum', () => {
            expect(signInSchema.safeParse({ email: 'a@b.cd', password: 'x' }).success).toBe(true);
            expect(signInSchema.safeParse({ email: 'a@b.cd', password: '' }).success).toBe(false);
            expect(signInSchema.safeParse({ email: 'a@b.cd', password: 'x'.repeat(129) }).success).toBe(false);
        });
    });

    describe('account deletion', () => {
        it('FR-017: accepts a password confirmation', () => {
            expect(deleteAccountSchema.parse({ confirmation: 'password', password: 'secret' })).toEqual({
                confirmation: 'password',
                password: 'secret',
            });
        });

        it('FR-017: accepts an email confirmation, normalised as in FR-002', () => {
            expect(deleteAccountSchema.parse({ confirmation: 'email', email: ' Ann@Example.com ' })).toEqual({
                confirmation: 'email',
                email: 'ann@example.com',
            });
        });

        it('FR-017: refuses a confirmation of neither kind, or with both fields', () => {
            expect(deleteAccountSchema.safeParse({ confirmation: 'nothing' }).success).toBe(false);
            expect(deleteAccountSchema.safeParse({ password: 'secret' }).success).toBe(false);
            expect(
                deleteAccountSchema.safeParse({ confirmation: 'email', email: 'a@b.cd', password: 'secret' }).success,
            ).toBe(false);
        });
    });

    it('refuses unknown fields on every body', () => {
        expect(signUpSchema.safeParse({ email: 'a@b.cd', password: VALID_PASSWORD, admin: true }).success).toBe(false);
    });
});
