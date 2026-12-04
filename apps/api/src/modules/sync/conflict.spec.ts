import { type Current, decideClear, decidePut, decideRemove, isClearedBy } from './conflict.js';

const live = (effectiveAt: number): Current => ({ effectiveAt, removed: false });
const tombstone = (effectiveAt: number): Current => ({ effectiveAt, removed: true });

describe('conflict decisions (ADR-0009 «Who wins»)', () => {
    describe('a put', () => {
        it('FR-003: of an unknown item is applied', () => {
            expect(decidePut(null, null, 100)).toEqual({ outcome: 'apply' });
        });

        it('FR-011: the later change wins whole, whichever arrives first', () => {
            expect(decidePut(live(100), null, 200)).toEqual({ outcome: 'apply' });
            expect(decidePut(live(200), null, 100)).toEqual({ outcome: 'superseded', by: 'version' });
        });

        it('FR-011: on a tie with a live version the later arrival wins', () => {
            expect(decidePut(live(100), null, 100)).toEqual({ outcome: 'apply' });
        });

        it('FR-012: a removal made after the put wins, even when the put arrives later', () => {
            expect(decidePut(tombstone(200), null, 100)).toEqual({ outcome: 'superseded', by: 'version' });
        });

        it('FR-012: on a tie the removal wins', () => {
            expect(decidePut(tombstone(100), null, 100)).toEqual({ outcome: 'superseded', by: 'version' });
        });

        it('FR-011, FR-012: a use after the removal brings the item back', () => {
            expect(decidePut(tombstone(100), null, 200)).toEqual({ outcome: 'apply' });
        });

        it('FR-012: a clear at or after the put supersedes it, though the item was unknown to the clearing device', () => {
            expect(decidePut(null, 200, 100)).toEqual({ outcome: 'superseded', by: 'marker' });
            expect(decidePut(null, 100, 100)).toEqual({ outcome: 'superseded', by: 'marker' });
            expect(decidePut(tombstone(50), 200, 100)).toEqual({ outcome: 'superseded', by: 'marker' });
        });

        it('FR-011, SC-004: older than both a later version and a clear, it loses to the version — the later version stays', () => {
            expect(decidePut(live(300), 200, 100)).toEqual({ outcome: 'superseded', by: 'version' });
        });

        it('FR-012 (Edge Cases): a phrase remembered after the clear survives it', () => {
            expect(decidePut(null, 100, 200)).toEqual({ outcome: 'apply' });
        });
    });

    describe('a removal', () => {
        it('FR-012: of an unknown item is applied, so an older put arriving later loses to it', () => {
            expect(decideRemove(null, 100)).toEqual({ outcome: 'apply' });
        });

        it('FR-012: wins over the versions made before it and on a tie', () => {
            expect(decideRemove(live(100), 200)).toEqual({ outcome: 'apply' });
            expect(decideRemove(live(100), 100)).toEqual({ outcome: 'apply' });
        });

        it('FR-011: loses to a version made after it', () => {
            expect(decideRemove(live(200), 100)).toEqual({ outcome: 'superseded', by: 'version' });
            expect(decideRemove(tombstone(200), 100)).toEqual({ outcome: 'superseded', by: 'version' });
        });
    });

    describe('a range clear', () => {
        it('FR-012: moves the marker forward only', () => {
            expect(decideClear(null, 100)).toEqual({ outcome: 'apply' });
            expect(decideClear(100, 200)).toEqual({ outcome: 'apply' });
            expect(decideClear(200, 100)).toEqual({ outcome: 'superseded', by: 'marker' });
            expect(decideClear(100, 100)).toEqual({ outcome: 'superseded', by: 'marker' });
        });

        it('FR-012: removes the versions made before it and, on a tie, at the same time', () => {
            expect(isClearedBy(99, 100)).toBe(true);
            expect(isClearedBy(100, 100)).toBe(true);
            expect(isClearedBy(101, 100)).toBe(false);
        });
    });
});
