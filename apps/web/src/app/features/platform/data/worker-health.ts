import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';
import { WORKER_SCRIPT } from '../../../core/pwa/sw-registration';

/** The worker's states in which it no longer serves new tabs from the device (`ngsw-worker.js` `DriverReadyState`). */
const DEGRADED = /^Driver state: (EXISTING_CLIENTS_ONLY|SAFE_MODE)\b/m;

/**
 * QA 2026-12-06 re-test BUG 1 (spec Edge Cases, changed 2026-12-06; ADR-0010): the Angular worker stays
 * degraded after a failed install — a first visit cut short, an update failed half-way — until the browser
 * starts it afresh, and it never tries again by itself. Its documented debugging page, `ngsw/state`, says
 * so; registering the same script under another address makes the browser install and start a new instance,
 * which reads what is already on the device and downloads the rest. The worker's code is untouched.
 */
@Injectable({ providedIn: 'root' })
export class WorkerHealth {
    private readonly view = inject(DOCUMENT).defaultView;
    private readonly logger = inject(AppLogger);

    /** `true` when the worker in control says it serves only the tabs already open. Unknown reads as healthy. */
    async isDegraded(): Promise<boolean> {
        const container = this.view?.navigator.serviceWorker;
        if (!this.view || !container?.controller) return false;
        try {
            const registration = await container.getRegistration();
            if (!registration) return false;
            const response = await this.view.fetch(new URL('ngsw/state', registration.scope).href, {
                cache: 'no-store',
            });
            return DEGRADED.test(await response.text());
        } catch (error: unknown) {
            this.logger.warn("The worker's state could not be read; it is taken as healthy", {
                error: describeError(error),
            });
            return false;
        }
    }

    /** Installs the worker afresh in the same scope; a refusal is logged, and the next start tries again. */
    async reinstall(): Promise<void> {
        const container = this.view?.navigator.serviceWorker;
        if (!container) return;
        try {
            const registration = await container.getRegistration();
            this.logger.warn('The worker is degraded after a failed install; installing it afresh', {
                scope: registration?.scope ?? null,
            });
            await container.register(
                `${WORKER_SCRIPT}?reinstall=${Date.now()}`,
                registration ? { scope: registration.scope } : undefined,
            );
        } catch (error: unknown) {
            this.logger.warn('The degraded worker could not be installed afresh; the next start tries again', {
                error: describeError(error),
            });
        }
    }
}
