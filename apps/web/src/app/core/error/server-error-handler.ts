import { ApplicationRef, ErrorHandler, inject, Injectable, Injector } from '@angular/core';

import { AppLogger } from '../logging/app-logger';

/**
 * Server only (platform/prerender Q3): any error while a page is built fails the build instead of
 * shipping a page drawn from a broken state. Rethrowing fails the render when Angular reported the
 * error itself (a component, a navigation); destroying the app fails it when the code that reported
 * it then swallows it (an effect's `catchError` after the no-network refusal) — the builder then gets
 * no page for the route and stops.
 */
@Injectable()
export class ServerErrorHandler implements ErrorHandler {
    private readonly injector = inject(Injector);
    private readonly logger = inject(AppLogger);

    handleError(error: unknown): void {
        this.logger.error('The prebuilt page cannot be built (platform/prerender)', { error });
        // Read lazily: the application injects its error handler while it is being created.
        const app = this.injector.get(ApplicationRef);
        try {
            if (!app.destroyed) app.destroy();
        } catch (destroyError: unknown) {
            // The render error is the one to report; a failed teardown is logged beside it, never instead.
            this.logger.error('The app could not be destroyed after a render error', { error: destroyError });
        }
        throw error;
    }
}
