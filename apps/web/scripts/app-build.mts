/**
 * The build id of `platform/pwa` (plan «Build id», FR-018, FR-016): which git commit a build came from and
 * when it was made, handed to the app as the `APP_BUILD` constant through `ng build --define`.
 */

/** `APP_BUILD=<object literal>` — `--define` inserts the value as code. */
export function appBuildDefine(shortSha: string | null, builtAt: Date): string {
    return `APP_BUILD=${JSON.stringify({ id: shortSha ?? 'unknown', builtAt: builtAt.toISOString() })}`;
}

/** The arguments of `ng build`: the stats file is what `preload-first-page.mts` reads next. */
export function ngBuildArgs(define: string): string[] {
    return ['build', '--stats-json', '--define', define];
}
