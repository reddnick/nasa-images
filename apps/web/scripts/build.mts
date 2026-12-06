/**
 * `pnpm build`, first step (platform/pwa, plan «Build id»): `ng build` with `APP_BUILD` defined as the
 * current commit's short sha and the build time, so the footer says which build runs (FR-018) and tabs
 * order builds by time (FR-016). The preload and page-check steps run after it (`package.json`).
 *
 *   node scripts/build.mts [ng build options…]
 */
import { execFileSync, spawnSync } from 'node:child_process';

import { appBuildDefine, ngBuildArgs } from './app-build.mts';

function shortSha(): string | null {
    try {
        return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() || null;
    } catch {
        return null;
    }
}

const result = spawnSync('ng', ngBuildArgs(appBuildDefine(shortSha(), new Date()), process.argv.slice(2)), {
    stdio: 'inherit',
});
process.exit(result.status ?? 1);
