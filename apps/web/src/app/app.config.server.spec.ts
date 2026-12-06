import { HttpClient } from '@angular/common/http';
import { ApplicationRef, ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { config } from './app.config.server';
import { ServerErrorHandler } from './core/error/server-error-handler';
import { AppLogger } from './core/logging/app-logger';

/**
 * The server config as the build renders with it — `app.config.ts` merged with `app.config.server.ts`
 * (review MEDIUM, 2026-12-06): the browser's interceptor chain (retry → cache → session → error) with the
 * no-network interceptor added, and the real server error handler. A request made while a page is built
 * must stop the render even though the error interceptor maps the refusal and the caller catches it.
 */
describe('app.config.server (the merged server config)', () => {
    const logged = vi.fn();

    beforeEach(() => {
        logged.mockReset();
        TestBed.configureTestingModule({
            providers: [...config.providers, { provide: AppLogger, useValue: { error: logged, warn: vi.fn() } }],
        });
    });

    it('FR-005: uses the server error handler', () => {
        expect(TestBed.inject(ErrorHandler)).toBeInstanceOf(ServerErrorHandler);
    });

    it('FR-005: a request while a page is built stops the render, even when the caller catches the refusal', () => {
        const app = TestBed.inject(ApplicationRef);
        const destroy = vi.spyOn(app, 'destroy').mockImplementation(() => undefined);
        let caught: unknown;

        TestBed.inject(HttpClient)
            .get('https://images-api.nasa.gov/search?q=moon')
            .subscribe({ error: (error: unknown) => (caught = error) });

        // The caller saw a failure (mapped by the browser's error interceptor) and would carry on…
        expect(caught).toBeDefined();
        // …but the render is stopped, and the build log names the refusal.
        expect(destroy).toHaveBeenCalledTimes(1);
        expect(logged).toHaveBeenCalledWith(expect.stringContaining('cannot be built'), {
            error: expect.objectContaining({ message: expect.stringContaining('prerender.network-refused') }),
        });
    });
});
