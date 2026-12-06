// The last step of the Netlify build command (netlify.toml): writes `_headers` into the publish
// folder, then checks the build against every Netlify rule — netlify.toml's redirects and those
// headers — and exits 1 when one does not hold, so Netlify publishes nothing (review of
// chore/deploy, CRITICAL 2: Netlify does not wait for CI's `pnpm check:deploy`).
//
//   node scripts/deploy/netlify-build.mjs apps/web/dist/web/browser
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { checkRepoBuild, readRedirects } from './check-netlify.mjs';
import { netlifyFiles } from './netlify-files.mjs';

const root = process.argv[2];
if (root === undefined) {
    process.stderr.write('usage: node scripts/deploy/netlify-build.mjs <publish dir>\n');
    process.exit(2);
}
let failures;
try {
    const { headers, csp } = netlifyFiles(resolve(root), readRedirects());
    writeFileSync(join(resolve(root), '_headers'), headers);
    process.stdout.write(`netlify-build: _headers written (CSP: ${csp.length} chars)\n`);
    failures = checkRepoBuild(resolve(root));
} catch (error) {
    failures = [error instanceof Error ? error.message : String(error)];
}
if (failures.length > 0) {
    for (const failure of failures) process.stderr.write(`netlify-build: ${failure}\n`);
    process.stderr.write('netlify-build: the build does not satisfy its Netlify rules; failing the deploy.\n');
    process.exit(1);
}
process.stdout.write('netlify-build: routes, caching, security headers and CSP checked against the build\n');
