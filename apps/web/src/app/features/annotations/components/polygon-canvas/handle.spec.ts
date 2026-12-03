import { handleGrip, HANDLE_RADIUS } from './handle';

describe('handleGrip', () => {
    it('FR-020: the knob sits the handle offset above the centre, in displayed pixels', () => {
        expect(handleGrip({ x: 100, y: 200 }, 40)).toEqual({ x: 100, y: 160 });
    });

    it('QA re-test 2 (FR-020, FR-030): with no room above the centre the knob goes below it, so it can always be grabbed', () => {
        expect(handleGrip({ x: 100, y: 18 }, 40)).toEqual({ x: 100, y: 58 });
        expect(handleGrip({ x: 100, y: 40 + HANDLE_RADIUS }, 40)).toEqual({ x: 100, y: HANDLE_RADIUS });
        expect(handleGrip({ x: 100, y: 40 + HANDLE_RADIUS - 0.1 }, 40).y).toBeGreaterThan(40);
    });
});
