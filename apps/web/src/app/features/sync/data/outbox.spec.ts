import { nextBatch, outboxCount, pendingItemKeys, refusedEntries, toOutboxEntries } from './outbox';
import { OutboxEntry } from './sync.models';

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function entry(n: number, phrase: string, madeAt: number, extra: Partial<OutboxEntry> = {}): OutboxEntry {
    return {
        accountId: 'acc-1',
        itemKey: `phrase:${phrase}`,
        held: false,
        change: { op: 'phrase.remove', id: uuid(n), madeAt, baseCursor: 0, phrase },
        ...extra,
    };
}

describe('outbox', () => {
    it("FR-022, FR-027: the owner's queued changes and the held ones among them; another account's are not counted", () => {
        const entries = [
            entry(1, 'moon', 1),
            entry(2, 'mars', 2, { held: true }),
            entry(3, 'venus', 3, { accountId: 'acc-2' }),
        ];
        expect(outboxCount(entries, 'acc-1')).toEqual({ pending: 2, held: 1 });
        expect(outboxCount(entries, null)).toEqual({ pending: 0, held: 0 });
    });

    it('FR-008, ADR-0009: one change per item goes — the newest; older ones of the item are stale and never sent', () => {
        const older = entry(1, 'moon', 10);
        const newer = entry(2, 'moon', 20);
        const other = entry(3, 'mars', 15);
        const { batch, stale } = nextBatch([newer, other, older], 'acc-1', 100);
        expect(batch).toEqual([other, newer]);
        expect(stale).toEqual([older]);
    });

    it("FR-027: held changes wait for the quota; FR-018: another account's changes are never sent", () => {
        const held = entry(1, 'moon', 10, { held: true });
        const foreign = entry(2, 'mars', 5, { accountId: 'acc-2' });
        const { batch, stale } = nextBatch([held, foreign], 'acc-1', 100);
        expect(batch).toEqual([]);
        expect(stale).toEqual([]);
    });

    it('FR-027: a newer change of an item replaces its held change', () => {
        const held = entry(1, 'moon', 10, { held: true });
        const newer = entry(2, 'moon', 20);
        expect(nextBatch([held, newer], 'acc-1', 100)).toEqual({ batch: [newer], stale: [held] });
    });

    it('a batch holds at most the given number of changes, the oldest first', () => {
        const entries = [entry(1, 'a1', 3), entry(2, 'a2', 1), entry(3, 'a3', 2)];
        expect(nextBatch(entries, 'acc-1', 2).batch.map(e => e.change.madeAt)).toEqual([1, 2]);
    });

    it('FR-010: the items with a change of the owner still waiting', () => {
        const entries = [entry(1, 'moon', 1), entry(2, 'mars', 2, { accountId: 'acc-2' })];
        expect(pendingItemKeys(entries, 'acc-1')).toEqual(new Set(['phrase:moon']));
    });

    it('FR-015: local changes become entries of the account with an id, a time and the cursor their author had', () => {
        let n = 0;
        const entries = toOutboxEntries([{ op: 'phrase.remove', phrase: 'moon' }, { op: 'history.clear' }], {
            accountId: 'acc-1',
            baseCursor: 7,
            nextId: () => uuid(++n),
            madeAt: () => 100,
        });
        expect(entries).toEqual([
            {
                accountId: 'acc-1',
                itemKey: 'phrase:moon',
                held: false,
                change: { op: 'phrase.remove', phrase: 'moon', id: uuid(1), madeAt: 100, baseCursor: 7 },
            },
            {
                accountId: 'acc-1',
                itemKey: 'history:clear',
                held: false,
                change: { op: 'history.clear', id: uuid(2), madeAt: 100, baseCursor: 7 },
            },
        ]);
    });

    it('QA 2026-12-05 re-test 2 BUG 2, FR-015 (owner 2026-12-05: «Stopped — reload»): a refusal names the changes it refused by their place in the batch; one that names none refuses none', () => {
        const batch = [entry(1, 'moon', 1), entry(2, 'mars', 2), entry(3, 'venus', 3)];
        expect(refusedEntries(batch, ['changes.2.madeAt', 'changes.0.phrase', 'changes.2.phrase'])).toEqual([
            batch[2],
            batch[0],
        ]);
        expect(refusedEntries(batch, ['changes.7.madeAt', 'sentAt', 'changes'])).toEqual([]);
        expect(refusedEntries(batch, [])).toEqual([]);
    });
});
