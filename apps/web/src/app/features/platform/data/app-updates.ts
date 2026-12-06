import { inject, Injectable } from '@angular/core';
import { NoNewVersionDetectedEvent, SwUpdate, VersionEvent, VersionReadyEvent } from '@angular/service-worker';
import { EMPTY, filter, map, Observable, tap } from 'rxjs';

import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';

function isReady(event: VersionEvent): event is VersionReadyEvent {
    return event.type === 'VERSION_READY';
}

function isNothingNew(event: VersionEvent): event is NoNewVersionDetectedEvent {
    return event.type === 'NO_NEW_VERSION_DETECTED';
}

/**
 * The only class that touches the Angular worker's `SwUpdate` (plan «Platform › Updates», ADR-0010).
 * Without the worker — not provided, or a browser that cannot run it — it reports nothing and checks
 * nothing, and the app behaves as before (FR-020).
 */
@Injectable({ providedIn: 'root' })
export class AppUpdates {
    private readonly sw = inject(SwUpdate, { optional: true });
    private readonly logger = inject(AppLogger);

    /** FR-020 */
    get isEnabled(): boolean {
        return this.sw?.isEnabled ?? false;
    }

    /**
     * FR-014: the hash of each version downloaded and ready. A failed download is logged and the old
     * version keeps running; the next check tries again (spec Edge Cases).
     */
    readonly ready$: Observable<string> = this.whenEnabled(sw =>
        sw.versionUpdates.pipe(
            tap(event => {
                if (event.type === 'VERSION_INSTALLATION_FAILED') {
                    this.logger.warn('A new version could not be installed; the current one keeps running', {
                        version: event.version.hash,
                    });
                }
            }),
            filter(isReady),
            map(event => event.latestVersion.hash),
        ),
    );

    /**
     * QA 2026-12-06 BUG 3: the hash of the version the server serves, each time a check finds nothing new to
     * download — a version the device already holds, which may not be the one a notice offers.
     */
    readonly served$: Observable<string> = this.whenEnabled(sw =>
        sw.versionUpdates.pipe(
            filter(isNothingNew),
            map(event => event.version.hash),
        ),
    );

    /** Spec Edge Cases: the version on the device is broken; the tab must switch when idle. */
    readonly unrecoverable$: Observable<void> = this.whenEnabled(sw =>
        sw.unrecoverable.pipe(
            tap(event =>
                this.logger.warn('The app version on this device is broken; switching when idle', {
                    reason: event.reason,
                }),
            ),
            map((): void => undefined),
        ),
    );

    /** FR-013: `true` when a new version was found. A failed check is logged and answers `false`. */
    async check(): Promise<boolean> {
        if (!this.sw || !this.isEnabled) return false;
        try {
            return await this.sw.checkForUpdate();
        } catch (error: unknown) {
            this.logger.warn('The check for a new version failed', { error: describeError(error) });
            return false;
        }
    }

    private whenEnabled<T>(stream: (sw: SwUpdate) => Observable<T>): Observable<T> {
        return this.sw && this.sw.isEnabled ? stream(this.sw) : EMPTY;
    }
}
