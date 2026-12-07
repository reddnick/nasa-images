import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { AppLogger } from '../../../../core/logging/app-logger';
import { Frame, Polygon, Vertex } from '../../data/annotation.models';

import { PolygonCanvasComponent } from './polygon-canvas.component';

const FRAME: Frame = { width: 400, height: 300 };
const SQUARE: readonly Vertex[] = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 },
];
const POLYGON: Polygon = {
    id: 'p1',
    imageId: 'A',
    vertices: SQUARE,
    rotation: 0,
    colorIndex: 0,
    order: 0,
    createdAt: 0,
    changedAt: 0,
};

class FakeContext {
    readonly calls: string[] = [];
    fillStyle = '';
    strokeStyle = '';
    lineWidth = 1;
    setTransform(...args: number[]): void {
        this.calls.push(`setTransform(${args.join(',')})`);
    }
    clearRect(): void {
        this.calls.push('clearRect');
    }
    setLineDash(): void {
        this.calls.push('setLineDash');
    }
    beginPath(): void {
        this.calls.push('beginPath');
    }
    arc(): void {
        this.calls.push('arc');
    }
    fill(): void {
        this.calls.push(`fill ${String(this.fillStyle)}`);
    }
    stroke(): void {
        this.calls.push('stroke');
    }
}

class FakePath {
    moveTo(): void {
        return undefined;
    }
    lineTo(): void {
        return undefined;
    }
    closePath(): void {
        return undefined;
    }
}

describe('PolygonCanvasComponent', () => {
    let fixture: ComponentFixture<PolygonCanvasComponent>;
    let canvas: HTMLCanvasElement;
    let context: FakeContext;
    let resize: (width: number, height: number) => void;
    let frames: FrameRequestCallback[];
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
    let contextAvailable = true;

    function point(type: string, x: number, y: number, init: MouseEventInit = {}): MouseEvent {
        const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...init });
        canvas.dispatchEvent(event);
        return event;
    }
    const press = (x: number, y: number): void => {
        point('pointerdown', x, y);
        point('pointerup', x, y);
    };
    function key(type: 'keydown' | 'keyup', name: string, init: KeyboardEventInit = {}): KeyboardEvent {
        const event = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...init });
        canvas.dispatchEvent(event);
        return event;
    }
    function flushFrames(): void {
        const pending = frames.splice(0);
        for (const frame of pending) frame(0);
    }

    async function render(
        polygons: readonly Polygon[] = [],
        size = { width: 400, height: 300 },
        dpr = 1,
    ): Promise<void> {
        frames = [];
        context = new FakeContext();
        let observed: ResizeObserverCallback | null = null;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: ResizeObserverCallback) {
                    observed = callback;
                }
                observe(): void {
                    return undefined;
                }
                disconnect(): void {
                    return undefined;
                }
            },
        );
        vi.stubGlobal('Path2D', FakePath);
        vi.stubGlobal('devicePixelRatio', dpr);
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
            () => (contextAvailable ? context : null) as never,
        );

        logger = { warn: vi.fn(), error: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [PolygonCanvasComponent],
            providers: [{ provide: AppLogger, useValue: logger }],
        }).compileComponents();
        fixture = TestBed.createComponent(PolygonCanvasComponent);
        fixture.componentRef.setInput('polygons', polygons);
        fixture.componentRef.setInput('frame', FRAME);
        fixture.componentRef.setInput('config', DEFAULT_ANNOTATIONS_CONFIG);
        await fixture.whenStable();
        const surface = (fixture.nativeElement as HTMLElement).querySelector('canvas');
        if (!surface) throw new Error('no canvas rendered');
        canvas = surface;
        resize = (width, height): void => {
            observed?.([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver);
        };
        resize(size.width, size.height);
        await fixture.whenStable();
    }

    afterEach(() => {
        contextAvailable = true;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('FR-030, FR-032: the canvas is a focusable application region (touch-action is computed CSS — checked in the e2e)', async () => {
        await render();
        expect(canvas.tagName).toBe('CANVAS');
        expect(canvas.getAttribute('tabindex')).toBe('0');
        expect(canvas.getAttribute('role')).toBe('application');
        expect(canvas.getAttribute('aria-label')).toMatch(/polygon/i);
    });

    it('FR-030 (e2e finding): a press focuses the canvas without scrolling the page under the finger', async () => {
        await render();
        const focus = vi.spyOn(canvas, 'focus');
        press(10, 10);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    it('FR-006, FR-007: clicks add points and a click on the first point closes the polygon', async () => {
        await render();
        const drawn: (readonly Vertex[])[] = [];
        fixture.componentInstance.polygonDrawn.subscribe(vertices => drawn.push(vertices));
        press(10, 10);
        press(100, 10);
        press(50, 80);
        press(12, 11);
        expect(drawn).toEqual([
            [
                { x: 10, y: 10 },
                { x: 100, y: 10 },
                { x: 50, y: 80 },
            ],
        ]);
    });

    it('FR-023, FR-024: points are recorded in image pixels whatever the displayed size', async () => {
        await render([], { width: 800, height: 600 });
        const drawn: (readonly Vertex[])[] = [];
        fixture.componentInstance.polygonDrawn.subscribe(vertices => drawn.push(vertices));
        press(20, 20);
        press(200, 20);
        press(100, 160);
        key('keydown', 'Enter');
        expect(drawn).toEqual([
            [
                { x: 10, y: 10 },
                { x: 100, y: 10 },
                { x: 50, y: 80 },
            ],
        ]);
    });

    it('FR-018, FR-026: pressing a polygon selects it; dragging moves it and reports the move on release', async () => {
        await render([POLYGON]);
        const moved: { id: string; vertices: readonly Vertex[] }[] = [];
        fixture.componentInstance.polygonMoved.subscribe(move => moved.push(move));
        point('pointerdown', 150, 150);
        expect(fixture.componentInstance.selectedId()).toBe('p1');
        point('pointermove', 170, 140);
        expect(moved).toEqual([]);
        point('pointerup', 170, 140);
        expect(moved).toEqual([{ id: 'p1', vertices: SQUARE.map(v => ({ x: v.x + 20, y: v.y - 10 })) }]);
    });

    it('FR-026, FR-027: Delete removes the selected polygon; a press on empty space clears the selection', async () => {
        await render([POLYGON]);
        const removed: string[] = [];
        fixture.componentInstance.polygonRemoved.subscribe(id => removed.push(id));
        press(150, 150);
        const event = key('keydown', 'Delete');
        expect(removed).toEqual(['p1']);
        expect(event.defaultPrevented).toBe(true);
        point('pointerdown', 350, 280);
        expect(fixture.componentInstance.selectedId()).toBeNull();
    });

    it('SC-007 (as built): Enter or Space picks polygons from the top of the stack with the keyboard alone; Shift goes back', async () => {
        await render([POLYGON, { ...POLYGON, id: 'p2', order: 1 }]);
        const selected = (): string | null => fixture.componentInstance.selectedId();
        expect(key('keydown', ' ').defaultPrevented).toBe(true);
        expect(selected()).toBe('p2');
        key('keydown', 'Enter');
        expect(selected()).toBe('p1');
        key('keydown', ' ');
        expect(selected()).toBe('p2');
        key('keydown', ' ', { shiftKey: true });
        expect(selected()).toBe('p1');
    });

    it('SC-007: with no polygons, or while drawing, Enter and Space are left to the draft', async () => {
        await render();
        const drawn = vi.fn();
        fixture.componentInstance.polygonDrawn.subscribe(drawn);
        expect(key('keydown', ' ').defaultPrevented).toBe(false);
        press(10, 10);
        press(100, 10);
        press(50, 80);
        key('keydown', 'Enter');
        expect(drawn).toHaveBeenCalledTimes(1);
    });

    it('FR-031: an arrow key nudges the selected polygon and the move is reported when the key is released', async () => {
        await render([POLYGON]);
        const moved: { id: string; vertices: readonly Vertex[] }[] = [];
        fixture.componentInstance.polygonMoved.subscribe(move => moved.push(move));
        press(150, 150);
        const down = key('keydown', 'ArrowRight', { shiftKey: true });
        expect(down.defaultPrevented).toBe(true);
        key('keyup', 'ArrowRight');
        expect(moved).toEqual([{ id: 'p1', vertices: SQUARE.map(v => ({ x: v.x + 10, y: v.y })) }]);
    });

    it('FR-029 (changed 2026-12-07): reports how many points the open draft has, and null once it closes or is discarded', async () => {
        await render();
        const sizes: (number | null)[] = [];
        fixture.componentInstance.draftSize.subscribe(size => sizes.push(size));
        press(10, 10);
        press(100, 10);
        press(50, 80);
        key('keydown', 'Enter');
        press(10, 10);
        key('keydown', 'Escape');
        expect(sizes).toEqual([1, 2, 3, null, 1, null]);
    });

    it('FR-007 (changed 2026-12-03): a refused close reports the hint, and the next point takes it away', async () => {
        await render();
        const hints: (string | null)[] = [];
        fixture.componentInstance.hint.subscribe(text => hints.push(text));
        press(10, 10);
        key('keydown', 'Enter');
        press(100, 10);
        expect(hints).toEqual(['A polygon needs at least three points', null]);
    });

    it('FR-004, FR-009 (changed 2026-12-03): the first Escape discards the draft and stays inside the editor; the second reaches the dialog', async () => {
        await render();
        const outside = vi.fn();
        (fixture.nativeElement as HTMLElement).parentElement?.addEventListener('keydown', outside);
        press(10, 10);
        press(100, 10);
        const first = key('keydown', 'Escape');
        expect(first.defaultPrevented).toBe(true);
        expect(outside).not.toHaveBeenCalled();
        key('keydown', 'Escape');
        expect(outside).toHaveBeenCalledTimes(1);
    });

    it('QA re-test BUG-1 (FR-004): with a polygon selected and no draft, Escape reaches the dialog, which closes', async () => {
        await render([POLYGON]);
        const outside = vi.fn();
        (fixture.nativeElement as HTMLElement).parentElement?.addEventListener('keydown', outside);
        press(150, 150);
        expect(fixture.componentInstance.selectedId()).toBe('p1');
        const escape = key('keydown', 'Escape');
        expect(escape.defaultPrevented).toBe(false);
        expect(outside).toHaveBeenCalledTimes(1);
    });

    it('FR-030: a cancelled touch drops the gesture without reporting anything', async () => {
        await render([POLYGON]);
        const moved = vi.fn();
        fixture.componentInstance.polygonMoved.subscribe(moved);
        point('pointerdown', 150, 150);
        point('pointermove', 170, 170);
        point('pointercancel', 170, 170);
        point('pointerup', 170, 170);
        expect(moved).not.toHaveBeenCalled();
    });

    it('FR-021: the angle is reported while a polygon is selected', async () => {
        await render([{ ...POLYGON, rotation: Math.PI / 2 }]);
        const angles: (number | null)[] = [];
        fixture.componentInstance.angleChange.subscribe(angle => angles.push(angle));
        press(150, 150);
        await fixture.whenStable();
        expect(angles.at(-1)).toBeCloseTo(90, 9);
        point('pointerdown', 380, 280);
        await fixture.whenStable();
        expect(angles.at(-1)).toBeNull();
    });

    it('FR-028: drawing happens once per animation frame, sharp on a high-density display', async () => {
        await render([POLYGON], { width: 400, height: 300 }, 2);
        flushFrames();
        const draws = (): number => context.calls.filter(call => call.startsWith('setTransform')).length;
        expect(draws()).toBe(1);
        expect(canvas.width).toBe(800);
        expect(canvas.height).toBe(600);
        expect(context.calls[0]).toBe('setTransform(2,0,0,2,0,0)');
        expect(context.calls.filter(call => call.startsWith('fill ')).length).toBeGreaterThan(0);

        context.calls.length = 0;
        point('pointerdown', 150, 150);
        point('pointermove', 160, 150);
        point('pointermove', 170, 150);
        await fixture.whenStable();
        flushFrames();
        expect(draws()).toBe(1);
    });

    it('FR-011: a press on empty space at the polygon limit reports the limit instead of starting a draft', async () => {
        const full = Array.from({ length: DEFAULT_ANNOTATIONS_CONFIG.maxPolygonsPerImage }, (_, i) => ({
            ...POLYGON,
            id: `p${i}`,
            order: i,
            vertices: SQUARE.map(v => ({ x: v.x / 10, y: v.y / 10 })),
        }));
        await render(full);
        const limits: string[] = [];
        fixture.componentInstance.limitHit.subscribe(limit => limits.push(limit));
        press(350, 250);
        expect(limits).toEqual(['polygons']);
    });

    it('FR-028 (review): a canvas the browser gives no 2D context is reported once, not drawn blank in silence', async () => {
        contextAvailable = false;
        await render([POLYGON]);
        flushFrames();
        point('pointerdown', 150, 150);
        await fixture.whenStable();
        flushFrames();
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/2D context/i), expect.anything());
    });

    it('FR-021 (review): the live angle stays within (-180°, 180°] however far a polygon is turned', async () => {
        await render([POLYGON]);
        const angles: (number | null)[] = [];
        fixture.componentInstance.angleChange.subscribe(angle => angles.push(angle));
        press(150, 150);
        for (let i = 0; i < 13; i++) key('keydown', ']', { shiftKey: true }); // 13 × 15° = 195°
        await fixture.whenStable();
        expect(angles.at(-1)).toBeCloseTo(-165, 9);
    });

    describe('sync FR-010: the gesture gate', () => {
        function record(): string[] {
            const events: string[] = [];
            const component = fixture.componentInstance;
            component.interactionChanged.subscribe(busy => events.push(busy ? 'busy' : 'idle'));
            component.polygonMoved.subscribe(() => events.push('moved'));
            component.polygonRotated.subscribe(() => events.push('rotated'));
            component.polygonDrawn.subscribe(() => events.push('drawn'));
            return events;
        }

        it('a drag is busy from the press to the release, and the release comes before the move', async () => {
            await render([POLYGON]);
            const events = record();
            point('pointerdown', 150, 150);
            point('pointermove', 170, 140);
            point('pointermove', 180, 140);
            point('pointerup', 180, 140);
            expect(events).toEqual(['busy', 'idle', 'moved']);
        });

        it('a draft is busy until it closes, and the close comes after the release', async () => {
            await render();
            const events = record();
            press(10, 10);
            press(100, 10);
            press(50, 80);
            key('keydown', 'Enter');
            expect(events).toEqual(['busy', 'idle', 'drawn']);
        });

        it('a keyboard nudge is busy until the key is released', async () => {
            await render([POLYGON]);
            press(150, 150);
            const events = record();
            key('keydown', 'ArrowRight');
            key('keydown', 'ArrowRight');
            key('keyup', 'ArrowRight');
            expect(events).toEqual(['busy', 'idle', 'moved']);
        });

        it('a cancelled gesture ends the busy state without a fact', async () => {
            await render([POLYGON]);
            const events = record();
            point('pointerdown', 150, 150);
            point('pointermove', 170, 140);
            point('pointercancel', 170, 140);
            expect(events).toEqual(['busy', 'idle']);
        });
    });
});
