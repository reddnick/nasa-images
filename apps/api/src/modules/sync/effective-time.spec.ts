import { effectiveTimeOf, pushClockOf, rebase } from './effective-time.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = 1_800_000_000_000;

describe('effective time (ADR-0009)', () => {
    it('FR-014: a change made at the same moment gets the same time on a device an hour fast, an hour slow or right', () => {
        const madeAgo = 5 * MINUTE;
        const times = [-HOUR, 0, 45 * MINUTE].map(skew => {
            const clock = pushClockOf(NOW, NOW + skew); // sent now, on a skewed clock
            return effectiveTimeOf(clock, NOW - madeAgo + skew, 0, []);
        });

        expect(times).toEqual([NOW - madeAgo, NOW - madeAgo, NOW - madeAgo]);
    });

    it('FR-014: a change "made" after it was sent, or in the future, is capped at the arrival', () => {
        const clock = pushClockOf(NOW, NOW - 1000);

        expect(effectiveTimeOf(clock, NOW + 10 * HOUR, 0, [])).toBe(NOW);
    });

    it('FR-014: a change never sorts before a version its author had pulled', () => {
        const clock = pushClockOf(NOW, NOW);
        const seen = { at: NOW - 1000, seq: 7 };

        expect(effectiveTimeOf(clock, NOW - 5000, 7, [seen])).toBe(NOW - 999);
        expect(effectiveTimeOf(clock, NOW - 5000, 9, [null, seen])).toBe(NOW - 999);
    });

    it('FR-011: a version the author had not pulled sets no floor — the times decide', () => {
        const clock = pushClockOf(NOW, NOW);

        expect(effectiveTimeOf(clock, NOW - 5000, 6, [{ at: NOW - 1000, seq: 7 }])).toBe(NOW - 5000);
    });

    it('FR-014: every timestamp inside the data moves by the device’s offset and stays at most the arrival', () => {
        const clock = pushClockOf(NOW, NOW + HOUR); // device an hour fast

        expect(rebase(clock, NOW + HOUR - 2000)).toBe(NOW - 2000);
        expect(rebase(clock, NOW + 3 * HOUR)).toBe(NOW);
    });

    it('FR-026 (owner 2026-12-05): a time older than the device’s lead is rebased to 0, never below — every synced time is ≥ 0', () => {
        const clock = pushClockOf(NOW, NOW + HOUR); // device an hour fast

        expect(rebase(clock, 0)).toBe(0);
        expect(rebase(clock, HOUR - 1)).toBe(0);
        expect(rebase(clock, HOUR + 1)).toBe(1);
    });

    it('ADR-0009 (review of the API half): never after the push arrived — a floor that would pass the arrival yields to it', () => {
        const clock = pushClockOf(NOW, NOW);
        const sameMillisecond = { at: NOW, seq: 3 };

        expect(effectiveTimeOf(clock, NOW - 5000, 3, [sameMillisecond])).toBe(NOW);
    });
});
