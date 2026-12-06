import { inject, isDevMode } from '@angular/core';
import { SwRegistrationOptions } from '@angular/service-worker';

import { SwRegistrationGate } from './sw-registration-gate';

/** The Angular worker's script, as the build copies it next to the app (ADR-0010). */
export const WORKER_SCRIPT = 'ngsw-worker.js';

/**
 * The worker's registration options (docs/specs/platform/pwa/plan.md «Registration»), provided as the
 * documented `SwRegistrationOptions` override: off in development and tests (FR-020: online behaviour
 * unchanged), and registered only when the gate opens — once the first page is usable (FR-003, SC-002).
 */
export function swRegistrationOptions(): SwRegistrationOptions {
    const gate = inject(SwRegistrationGate);
    return { enabled: !isDevMode(), registrationStrategy: () => gate.opened$ };
}
