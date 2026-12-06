import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

import { APP_VERSION } from '../../../core/config/app-version.token';
import { AppLogger } from '../../../core/logging/app-logger';

/** Tab key (session storage) of the switches this tab made on its own (plan «Device keys», QA 2026-12-06 BUG 3). */
export const SWITCHED_FROM_KEY = 'nasa-search.app.switched-from';

/** At most this many switches are remembered per tab — far more than one session ever makes. */
const MAX_RECORDS = 20;

interface SwitchRecord {
    /** The build the tab ran when it switched. */
    readonly from: string;
    /** What it switched for: a build id, `switch` (another tab's Reload) or `unrecoverable`. */
    readonly toward: string;
}

function isRecord(value: unknown): value is SwitchRecord {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof Reflect.get(value, 'from') === 'string' &&
        typeof Reflect.get(value, 'toward') === 'string'
    );
}

function parse(raw: string | null): readonly SwitchRecord[] {
    if (raw === null) return [];
    try {
        const value: unknown = JSON.parse(raw);
        return Array.isArray(value) ? value.filter(isRecord) : [];
    } catch {
        return [];
    }
}

/**
 * QA 2026-12-06 BUG 3 (FR-014, FR-016): a tab reloads on its own at most once for the same reason from the
 * same build. A reload is a navigation, and the worker hands it the newest version it holds; when that is
 * the build the tab already ran — a newer build seen on the device that the worker no longer serves, a
 * broken version served again — another reload would bring it back once more, without end. The record
 * lives in session storage, so it belongs to this tab and survives its reloads. The loads before this one
 * decide: a switch recorded in this load is not yet a switch that failed.
 */
@Injectable({ providedIn: 'root' })
export class SwitchGuard {
    private readonly own = inject(APP_VERSION).id;
    private readonly logger = inject(AppLogger);
    private readonly storage = this.open();
    private readonly earlier: readonly SwitchRecord[] = parse(this.read());

    /** This tab switched for `toward` from this very build in an earlier load, and came back to it. */
    hasLeftFor(toward: string): boolean {
        return this.earlier.some(record => record.from === this.own && record.toward === toward);
    }

    /** A switch for `toward` starts: recorded for the loads that follow. */
    leaving(toward: string): void {
        const records = [...parse(this.read()), { from: this.own, toward }].slice(-MAX_RECORDS);
        try {
            this.storage?.setItem(SWITCHED_FROM_KEY, JSON.stringify(records));
        } catch (error: unknown) {
            this.logger.warn('A switch of version could not be recorded for this tab', { error });
        }
    }

    private read(): string | null {
        try {
            return this.storage?.getItem(SWITCHED_FROM_KEY) ?? null;
        } catch {
            return null;
        }
    }

    private open(): Storage | null {
        try {
            return inject(DOCUMENT).defaultView?.sessionStorage ?? null;
        } catch (error: unknown) {
            this.logger.warn('Session storage is not available; a switch of version is not guarded', { error });
            return null;
        }
    }
}
