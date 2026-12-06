import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../../../core/logging/app-logger';

import { WorkerHealth } from './worker-health';

const SCOPE = 'https://app.test/';

interface FakeView {
    readonly fetch: ReturnType<typeof vi.fn>;
    readonly navigator: {
        readonly serviceWorker: {
            controller: object | null;
            readonly getRegistration: ReturnType<typeof vi.fn>;
            readonly register: ReturnType<typeof vi.fn>;
        };
    };
}

function view(state: string | Error, controller: object | null = {}): FakeView {
    return {
        fetch: vi.fn(() =>
            state instanceof Error
                ? Promise.reject(state)
                : Promise.resolve(
                      new Response(`NGSW Debug Info:\n\nDriver version: 22.3.2\n${state}\nLatest manifest hash: abc\n`),
                  ),
        ),
        navigator: {
            serviceWorker: {
                controller,
                getRegistration: vi.fn(() => Promise.resolve({ scope: SCOPE })),
                register: vi.fn(() => Promise.resolve({ scope: SCOPE })),
            },
        },
    };
}

describe('WorkerHealth', () => {
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    function health(fake: FakeView | null): WorkerHealth {
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: fake } },
                { provide: AppLogger, useValue: logger },
            ],
        });
        return TestBed.inject(WorkerHealth);
    }

    it("QA 2026-12-06 re-test BUG 1: the worker's own state page saying it serves existing tabs only is degraded", async () => {
        const fake = view('Driver state: EXISTING_CLIENTS_ONLY (Degraded due to: Response not Ok)');
        expect(await health(fake).isDegraded()).toBe(true);
        expect(fake.fetch).toHaveBeenCalledWith(`${SCOPE}ngsw/state`, { cache: 'no-store' });
    });

    it('QA 2026-12-06 re-test BUG 1: safe mode is degraded too; normal is not', async () => {
        expect(await health(view('Driver state: SAFE_MODE (Initialization failed)')).isDegraded()).toBe(true);
        TestBed.resetTestingModule();
        expect(await health(view('Driver state: NORMAL ((nominal))')).isDegraded()).toBe(false);
    });

    it('QA 2026-12-06 re-test BUG 1: without a worker in control nothing is asked; a failed read is not degraded', async () => {
        const uncontrolled = view('Driver state: EXISTING_CLIENTS_ONLY', null);
        expect(await health(uncontrolled).isDegraded()).toBe(false);
        expect(uncontrolled.fetch).not.toHaveBeenCalled();
        TestBed.resetTestingModule();
        expect(await health(view(new TypeError('Failed to fetch'))).isDegraded()).toBe(false);
        TestBed.resetTestingModule();
        expect(await health(null).isDegraded()).toBe(false);
    });

    it('QA 2026-12-06 re-test BUG 1: reinstalling registers the same worker under a new address, so the browser starts it afresh', async () => {
        const fake = view('Driver state: EXISTING_CLIENTS_ONLY');
        await health(fake).reinstall();
        expect(fake.navigator.serviceWorker.register).toHaveBeenCalledTimes(1);
        const [script, options] = fake.navigator.serviceWorker.register.mock.calls[0] as [string, RegistrationOptions];
        expect(script).toMatch(/^ngsw-worker\.js\?reinstall=\d+$/);
        expect(options).toEqual({ scope: SCOPE });
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/degraded/i), expect.anything());
    });

    it('QA 2026-12-06 re-test BUG 1: a reinstall the browser refuses is logged, never thrown', async () => {
        const fake = view('Driver state: EXISTING_CLIENTS_ONLY');
        fake.navigator.serviceWorker.register.mockRejectedValue(new Error('denied'));
        await expect(health(fake).reinstall()).resolves.toBeUndefined();
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/could not/i), expect.anything());
    });
});
