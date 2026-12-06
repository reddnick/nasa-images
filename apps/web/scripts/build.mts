/**
 * `pnpm build`, first step (platform/pwa, plan «Build id»): `ng build` with `APP_BUILD` defined as the
 * current commit's short sha and the build time, so the footer says which build runs (FR-018) and tabs
 * order builds by time (FR-016). The preload and page-check steps run after it (`package.json`).
 *
 *   node scripts/build.mts [ng build options…]
 */
import { execFileSync, spawnSync } from 'node:child_process';

import { appBuildDefine, ngBuildArgs } from './app-build.mts';

/** The commit's short sha; outside git, or when git fails, the build says why and goes on as `unknown`. */
function shortSha(): string | null {
    try {
        return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() || null;
    } catch (error: unknown) {
        const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
        console.warn(`build: no git commit for APP_BUILD (${reason}); the build id is "unknown"`);
        return null;
    }
}

const result = spawnSync('ng', ngBuildArgs(appBuildDefine(shortSha(), new Date()), process.argv.slice(2)), {
    stdio: 'inherit',
});
process.exit(result.status ?? 1);
