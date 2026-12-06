import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { defer, EMPTY, filter, fromEvent, map, merge, NEVER, Observable, of, share } from 'rxjs';

import { APP_VERSION, AppBuild } from '../../../core/config/app-version.token';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { isRecord } from '../../../core/validation/checked';

const CHANNEL_NAME = 'nasa-search.app';

/** Device key of the newest build any tab has run (docs/specs/platform/pwa/plan.md «Device keys», FR-016). */
export const NEWEST_BUILD_KEY = 'nasa-search.app.newest-build';

type TabMessage = { readonly kind: 'build'; readonly build: AppBuild } | { readonly kind: 'switch' };

function isBuild(value: unknown): value is AppBuild {
    return isRecord(value) && typeof value['id'] === 'string' && typeof value['builtAt'] === 'string';
}

function toMessage(data: unknown): TabMessage | null {
    if (!isRecord(data)) return null;
    if (data['kind'] === 'switch') return { kind: 'switch' };
    const build = data['build'];
    return data['kind'] === 'build' && isBuild(build) ? { kind: 'build', build } : null;
}

function parseBuild(raw: string | null): AppBuild | null {
    if (raw === null) return null;
    try {
        const value: unknown = JSON.parse(raw);
        return isBuild(value) ? value : null;
    } catch {
        return null;
    }
}

function isChannelConstructor(value: unknown): value is typeof BroadcastChannel {
    return typeof value === 'function';
}

/**
 * The tabs of the app talking to each other (FR-014, FR-016; plan «Platform › Updates»): each announces
 * its build, a tab hears of a newer one, and Reload in one tab asks the others to switch. Over a
 * `BroadcastChannel`; the newest build is also kept in the profile, so a tab that starts — or a browser
 * without the channel — still finds it. Builds are ordered by `builtAt`.
 */
@Injectable({ providedIn: 'root' })
export class TabChannel {
    private readonly storage = inject(BrowserStorage);
    private readonly own = inject(APP_VERSION);
    private readonly channel = this.open();
    private readonly messages$: Observable<TabMessage> = this.channel
        ? fromEvent<MessageEvent>(this.channel, 'message').pipe(
              map(event => toMessage(event.data)),
              filter((message): message is TabMessage => message !== null),
              share(),
          )
        : NEVER;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.channel?.close());
    }

    /** FR-016: tells the other tabs which build runs here, and records it as the newest when it is. */
    announce(): void {
        const recorded = parseBuild(this.storage.get(NEWEST_BUILD_KEY));
        if (recorded === null || this.isNewer(this.own, recorded)) {
            this.storage.set(NEWEST_BUILD_KEY, JSON.stringify(this.own));
        }
        this.channel?.postMessage({ kind: 'build', build: this.own });
    }

    /**
     * QA 2026-12-06 BUG 3: the newer build recorded on the device cannot be reached — this tab reloaded for
     * it and the worker gave it this build again. This build is the newest the device runs, so it is
     * recorded as such, and the tabs that start after it do not try in turn.
     */
    recordAsNewest(): void {
        this.storage.set(NEWEST_BUILD_KEY, JSON.stringify(this.own));
    }

    /** FR-014, FR-016: Reload here — every other tab switches as soon as it is idle. */
    requestSwitch(): void {
        this.channel?.postMessage({ kind: 'switch' });
    }

    /** FR-016: a build newer than this tab's runs, or ran, in another tab. */
    readonly newerBuild$: Observable<AppBuild> = merge(
        defer(() => {
            const recorded = parseBuild(this.storage.get(NEWEST_BUILD_KEY));
            return recorded ? of(recorded) : EMPTY;
        }),
        this.messages$.pipe(
            map(message => (message.kind === 'build' ? message.build : null)),
            filter((build): build is AppBuild => build !== null),
        ),
        this.storage.changes(NEWEST_BUILD_KEY).pipe(
            map(() => parseBuild(this.storage.get(NEWEST_BUILD_KEY))),
            filter((build): build is AppBuild => build !== null),
        ),
    ).pipe(filter(build => this.isNewer(build, this.own)));

    /** FR-014: another tab's Reload. */
    readonly switchRequested$: Observable<void> = this.messages$.pipe(
        filter(message => message.kind === 'switch'),
        map((): void => undefined),
    );

    private isNewer(build: AppBuild, than: AppBuild): boolean {
        return Date.parse(build.builtAt) > Date.parse(than.builtAt);
    }

    private open(): BroadcastChannel | null {
        const view = inject(DOCUMENT).defaultView;
        const Channel: unknown = view ? Reflect.get(view, 'BroadcastChannel') : undefined;
        return isChannelConstructor(Channel) ? new Channel(CHANNEL_NAME) : null;
    }
}
