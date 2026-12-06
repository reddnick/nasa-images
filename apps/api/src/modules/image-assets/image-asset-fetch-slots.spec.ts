import { ImageAssetFetchSlots, type SlotDecision } from './image-asset-fetch-slots.js';

/** The release of an allowed decision, or fails the test. */
function releaseOf(decision: SlotDecision): () => void {
    if (!decision.allowed) throw new Error('expected a slot');
    return decision.release;
}

describe('ImageAssetFetchSlots', () => {
    it('review 2026-12-05: an IP holds at most its per-IP cap of fetches at once; another IP still gets one', () => {
        const slots = new ImageAssetFetchSlots({ global: 10, perIp: 2 });

        expect(slots.acquire('10.0.0.1').allowed).toBe(true);
        expect(slots.acquire('10.0.0.1').allowed).toBe(true);
        expect(slots.acquire('10.0.0.1')).toEqual({ allowed: false });
        expect(slots.acquire('10.0.0.2').allowed).toBe(true);
        expect(slots.inFlight()).toBe(3);
    });

    it('review 2026-12-05: all IPs together hold at most the global cap', () => {
        const slots = new ImageAssetFetchSlots({ global: 3, perIp: 2 });
        slots.acquire('10.0.0.1');
        slots.acquire('10.0.0.2');
        slots.acquire('10.0.0.3');

        expect(slots.acquire('10.0.0.4')).toEqual({ allowed: false });
        expect(slots.inFlight()).toBe(3);
    });

    it('review 2026-12-05: a released slot is free again, for that IP and globally', () => {
        const slots = new ImageAssetFetchSlots({ global: 2, perIp: 1 });
        const release = releaseOf(slots.acquire('10.0.0.1'));
        slots.acquire('10.0.0.2');
        expect(slots.acquire('10.0.0.1').allowed).toBe(false);
        expect(slots.acquire('10.0.0.3').allowed).toBe(false);

        release();

        expect(slots.acquire('10.0.0.1').allowed).toBe(true);
    });

    it('review 2026-12-05: releasing twice frees one slot only', () => {
        const slots = new ImageAssetFetchSlots({ global: 5, perIp: 2 });
        const release = releaseOf(slots.acquire('10.0.0.1'));
        slots.acquire('10.0.0.1');

        release();
        release();

        expect(slots.inFlight()).toBe(1);
        expect(slots.acquire('10.0.0.1').allowed).toBe(true);
        expect(slots.acquire('10.0.0.1').allowed).toBe(false);
    });

    it('review 2026-12-05: a refused acquire takes nothing, and an IP with nothing in flight is forgotten', () => {
        const slots = new ImageAssetFetchSlots({ global: 1, perIp: 1 });
        const release = releaseOf(slots.acquire('10.0.0.1'));
        slots.acquire('10.0.0.2');
        expect(slots.sourceCount()).toBe(1);

        release();

        expect(slots.inFlight()).toBe(0);
        expect(slots.sourceCount()).toBe(0);
    });
});
