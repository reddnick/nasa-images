/**
 * The last step of `pnpm build` (perf item 1): `index.html` preloads every
 * lazy chunk the first page (`/` → `/search`) needs, so they download in
 * parallel with `main` instead of in four rounds of `import()` after it.
 * Reads the metafile `ng build --stats-json` writes beside the output.
 *
 *   node scripts/preload-first-page.mts
 *
 * The account and privacy pages, the account menu panel, the snack bar and
 * the dialogs stay lazy: they are dynamic imports this never follows. The
 * build fails if Material's dialog code reaches the first page (perf item 4).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    firstPageChunks,
    initialChunks,
    parseMetafile,
    withInputs,
    withModulePreloads,
} from './first-page-preloads.mts';

/**
 * What `/search` loads before it can paint, in `app.routes.ts` order: the lazy parent's three
 * domains and the search page. Keep in step with `app.routes.ts` and `search.routes.ts` — a
 * missing entry fails the build; a new one left out here only loses its preload.
 */
const FIRST_PAGE_ENTRIES = [
    'src/app/features/search/index.ts',
    'src/app/features/annotations/index.ts',
    'src/app/features/sync/index.ts',
    'src/app/features/search/pages/search/search.page.ts',
];

/** Material's and the CDK's dialog modules (perf item 4). */
const DIALOG_CODE = /@angular\/(material|cdk)\/fesm2022\/dialog\.mjs$/;

const DIST = resolve(import.meta.dirname, '../dist/web');
const INDEX = resolve(DIST, 'browser/index.html');

const metafile = parseMetafile(JSON.parse(readFileSync(resolve(DIST, 'browser-stats.json'), 'utf8')));
const chunks = firstPageChunks(metafile, FIRST_PAGE_ENTRIES);

// Perf item 4: Material's dialog code loads on the first dialog (`LazyDialog`), never with the first page.
const dialogCode = withInputs(metafile, [...initialChunks(metafile), ...chunks], DIALOG_CODE);
if (dialogCode.length > 0) {
    throw new Error(
        `dialog code is on the first page — open dialogs through LazyDialog, never import them statically:\n  ${dialogCode.join('\n  ')}`,
    );
}
writeFileSync(INDEX, withModulePreloads(readFileSync(INDEX, 'utf8'), chunks));

const bytes = chunks.reduce((sum, file) => sum + readFileSync(resolve(DIST, 'browser', file)).length, 0);
process.stdout.write(`preload-first-page: ${chunks.length} chunks, ${(bytes / 1000).toFixed(2)} kB raw\n`);
