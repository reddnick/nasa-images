import { toAccount } from './account.mapper';

describe('toAccount', () => {
    it('FR-021: keeps only the email, the id and the two times, as ISO strings (serialisable)', () => {
        const account = toAccount({
            id: 'a1',
            email: 'ann@example.com',
            createdAt: '2026-12-03T10:00:00.000Z',
            lastSignInAt: '2026-12-04T08:30:00.000Z',
        });
        expect(account).toEqual({
            id: 'a1',
            email: 'ann@example.com',
            createdAt: '2026-12-03T10:00:00.000Z',
            lastSignInAt: '2026-12-04T08:30:00.000Z',
        });
        expect(JSON.parse(JSON.stringify(account))).toEqual(account);
    });
});
