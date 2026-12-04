import { PasswordHasher, type ScryptCost } from './password-hasher.js';

const CHEAP: ScryptCost = { N: 2 ** 10, r: 8, p: 1 };

describe('PasswordHasher', () => {
    const hasher = new PasswordHasher(CHEAP);

    it('FR-018: verifies the password it hashed and refuses any other', async () => {
        const stored = await hasher.hash('correct horse battery');

        expect(await hasher.verify('correct horse battery', stored)).toBe(true);
        expect(await hasher.verify('correct horse batterY', stored)).toBe(false);
        expect(await hasher.verify(' correct horse battery', stored)).toBe(false);
    });

    it('FR-018: never stores the password — a salted, self-describing scrypt string', async () => {
        const first = await hasher.hash('correct horse battery');
        const second = await hasher.hash('correct horse battery');

        expect(first).toMatch(/^scrypt\$1024\$8\$1\$[\w-]{22}\$[\w-]{86}$/);
        expect(first).not.toContain('correct');
        expect(first).not.toBe(second);
    });

    it('treats canonically equivalent Unicode as the same password (NFKC)', async () => {
        const composed = 'café au lait';
        const decomposed = 'café au lait';
        const stored = await hasher.hash(composed);

        expect(await hasher.verify(decomposed, stored)).toBe(true);
    });

    it('verifies with the cost written in the stored string, not the current one', async () => {
        const stored = await hasher.hash('correct horse battery');
        const stronger = new PasswordHasher({ N: 2 ** 11, r: 8, p: 1 });

        expect(await stronger.verify('correct horse battery', stored)).toBe(true);
        expect(stronger.needsRehash(stored)).toBe(true);
        expect(hasher.needsRehash(stored)).toBe(false);
    });

    it.each(['', 'plain', 'scrypt$x$8$1$abc$def', 'bcrypt$1024$8$1$abc$def', 'scrypt$1024$8$1$$'])(
        'refuses a malformed stored value %j instead of throwing',
        async stored => {
            expect(await hasher.verify('anything', stored)).toBe(false);
        },
    );
});
