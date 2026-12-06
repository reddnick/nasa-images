/**
 * The two production builds the PWA suite needs (docs/specs/platform/pwa/plan.md «Verification»): build A,
 * then build B from the same sources a moment later — a new `APP_BUILD` time, so a new `main`, so a new
 * version for the worker (User Story 3). Copied to `dist/pwa/a` and `dist/pwa/b`.
 *
 *   node e2e/pwa/build-pair.mts
 */
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const WEB = resolve(import.meta.dirname, '../..');
const OUT = resolve(WEB, 'dist/pwa');

rmSync(OUT, { recursive: true, force: true });
for (const name of ['a', 'b']) {
    execFileSync('pnpm', ['run', 'build'], { cwd: WEB, stdio: 'inherit' });
    cpSync(resolve(WEB, 'dist/web/browser'), resolve(OUT, name), { recursive: true });
}
