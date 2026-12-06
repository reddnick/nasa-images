import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../logging/app-logger';

import { ServerErrorHandler } from './server-error-handler';

describe('ServerErrorHandler (server only)', () => {
    const destroy = vi.fn();
    const error = vi.fn();
    let app: { destroyed: boolean; destroy: typeof destroy };

    beforeEach(() => {
        destroy.mockReset();
        error.mockReset();
        app = { destroyed: false, destroy };
        TestBed.configureTestingModule({
            providers: [
                ServerErrorHandler,
                { provide: ApplicationRef, useValue: app },
                { provide: AppLogger, useValue: { error, warn: vi.fn() } },
            ],
        });
    });

    it('FR-005, FR-014: rethrows a render error, so the page is not built from a broken render', () => {
        const failure = new Error('boom');

        expect(() => TestBed.inject(ServerErrorHandler).handleError(failure)).toThrow(failure);
    });

    it('FR-005, FR-014: stops the render, so the build fails even when the caller swallows the error', () => {
        expect(() => TestBed.inject(ServerErrorHandler).handleError(new Error('swallowed later'))).toThrow();

        expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('FR-005: names the error in the build log', () => {
        const failure = new Error('prerender.network-refused: GET /api/v1/accounts/me');

        expect(() => TestBed.inject(ServerErrorHandler).handleError(failure)).toThrow();

        expect(error).toHaveBeenCalledWith(expect.stringContaining('cannot be built'), { error: failure });
    });

    it('review LOW: an app that fails to destroy does not hide the render error behind its own', () => {
        destroy.mockImplementation(() => {
            throw new Error('destroy failed');
        });
        const failure = new Error('the render error');

        expect(() => TestBed.inject(ServerErrorHandler).handleError(failure)).toThrow(failure);
        expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('does not destroy an app twice', () => {
        app.destroyed = true;

        expect(() => TestBed.inject(ServerErrorHandler).handleError(new Error('again'))).toThrow();

        expect(destroy).not.toHaveBeenCalled();
    });
});
