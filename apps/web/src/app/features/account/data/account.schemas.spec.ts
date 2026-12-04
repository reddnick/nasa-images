import { accountEnvelopeSchema } from './account.schemas';

const DTO = {
    id: '6f1c2c1e-1b7e-4c38-9c55-2a1d2f9f7a10',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};

describe('accountEnvelopeSchema', () => {
    it('FR-021: accepts the account the API sends inside { data }', () => {
        const parsed = accountEnvelopeSchema.safeParse({ data: DTO });
        expect(parsed.success).toBe(true);
        expect(parsed.data?.data).toEqual(DTO);
    });

    it('FR-021: strips fields the app does not rely on, so nothing else enters the store', () => {
        const parsed = accountEnvelopeSchema.safeParse({ data: { ...DTO, passwordHash: 'x', name: 'Ann' } });
        expect(parsed.success).toBe(true);
        expect(parsed.data?.data).toEqual(DTO);
    });

    it.each(['id', 'email', 'createdAt', 'lastSignInAt'] as const)('refuses an account without %s', field => {
        const { [field]: _dropped, ...rest } = DTO;
        expect(accountEnvelopeSchema.safeParse({ data: rest }).success).toBe(false);
    });

    it('refuses a wrong type and a date that is not ISO', () => {
        expect(accountEnvelopeSchema.safeParse({ data: { ...DTO, email: 42 } }).success).toBe(false);
        expect(accountEnvelopeSchema.safeParse({ data: { ...DTO, createdAt: 'yesterday' } }).success).toBe(false);
    });

    it('refuses a body without the envelope', () => {
        expect(accountEnvelopeSchema.safeParse(DTO).success).toBe(false);
    });
});
