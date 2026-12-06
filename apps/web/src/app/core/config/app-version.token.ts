import { InjectionToken, isDevMode } from '@angular/core';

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

/**
 * The defined build, or `dev` under `ng serve` and `ng test`. A production build without its id fails
 * loudly: as "1970" it would count as older than every tab and freeze itself at once (FR-016).
 */
export function resolveAppBuild(defined: AppBuild | undefined, isDev: boolean): AppBuild {
    if (defined) return defined;
    if (isDev) return DEV_BUILD;
    throw new Error('APP_BUILD is not defined: build the app with scripts/build.mts (pnpm build), not ng build alone');
}

export const APP_VERSION = new InjectionToken<AppBuild>('APP_VERSION', {
    providedIn: 'root',
    factory: (): AppBuild => resolveAppBuild(typeof APP_BUILD === 'undefined' ? undefined : APP_BUILD, isDevMode()),
});
