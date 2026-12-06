import { Injectable } from '@angular/core';
import { Observable, ReplaySubject } from 'rxjs';

/**
 * FR-003: the one-shot gate the worker's registration waits for (`SwRegistrationOptions.registrationStrategy`,
 * docs/specs/platform/pwa/plan.md «Registration»). The platform effect `openRegistrationGate` opens it once
 * the first page is usable, so prefetching the whole app never competes with the first search (SC-002).
 */
@Injectable({ providedIn: 'root' })
export class SwRegistrationGate {
    private readonly opened = new ReplaySubject<void>(1);
    private isOpen = false;

    /** Emits once, when the gate opens — to listeners that come later too. */
    readonly opened$: Observable<void> = this.opened.asObservable();

    open(): void {
        if (this.isOpen) return;
        this.isOpen = true;
        this.opened.next();
        this.opened.complete();
    }
}
