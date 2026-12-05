import { Injectable } from '@angular/core';
import { BehaviorSubject, filter, map, Observable, take } from 'rxjs';

/**
 * Whether the history and polygons the browser profile holds may be shown
 * yet (sync FR-017, changed 2026-12-04). Open by default: a device without
 * an account shows its copy at once. Sync holds it at start-up while the
 * profile holds an account's copy and the session is not yet known, and
 * releases it once the copy is shown to its owner or hidden from everyone
 * else. Core owns it, so the history and annotations wait for it without
 * importing sync.
 */
@Injectable({ providedIn: 'root' })
export class DeviceCopyGate {
    private readonly open = new BehaviorSubject(true);

    get isOpen(): boolean {
        return this.open.value;
    }

    hold(): void {
        this.open.next(false);
    }

    release(): void {
        this.open.next(true);
    }

    /** Emits once, as soon as the copy may be shown — at once when it already may. */
    whenOpen(): Observable<void> {
        return this.open.pipe(
            filter(isOpen => isOpen),
            take(1),
            map((): void => undefined),
        );
    }
}
