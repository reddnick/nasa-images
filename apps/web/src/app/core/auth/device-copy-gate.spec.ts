import { DeviceCopyGate } from './device-copy-gate';

describe('DeviceCopyGate', () => {
    it('sync FR-017: open by default — a device without an account shows its copy at once', () => {
        const gate = new DeviceCopyGate();
        const seen = vi.fn();
        gate.whenOpen().subscribe({ next: seen, complete: () => seen('done') });
        expect(gate.isOpen).toBe(true);
        expect(seen.mock.calls).toEqual([[undefined], ['done']]);
    });

    it('sync FR-017: held while the session is unknown, the copy waits until it is released', () => {
        const gate = new DeviceCopyGate();
        gate.hold();
        const seen = vi.fn();
        gate.whenOpen().subscribe(seen);
        expect(seen).not.toHaveBeenCalled();
        gate.release();
        gate.hold();
        gate.release();
        expect(seen).toHaveBeenCalledTimes(1);
    });
});
