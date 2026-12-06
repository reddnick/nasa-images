import { InjectionToken } from '@angular/core';

/** Which build of the app is running (FR-018); builds are ordered by `builtAt` (FR-016). */
export interface AppBuild {
    /** The git short sha the build was made from, or `dev`. */
    readonly id: string;
    /** ISO time of the build. */
    readonly builtAt: string;
}

/**
 * Replaced at build time by `scripts/build.mjs` (`ng build --define`,
 * docs/specs/platform/pwa/plan.md «Build id»); absent under `ng serve` and
 * `ng test`.
 */
declare const APP_BUILD: AppBuild | undefined;

const DEV_BUILD: AppBuild = { id: 'dev', builtAt: '1970-01-01T00:00:00Z' };

export const APP_VERSION = new InjectionToken<AppBuild>('APP_VERSION', {
    providedIn: 'root',
    factory: (): AppBuild => (typeof APP_BUILD === 'undefined' ? DEV_BUILD : APP_BUILD),
});
