/**
 * The last step of `pnpm build` (perf item 1): `index.html` preloads every
 * lazy chunk the first page (`/` → `/search`) needs, so they download in
 * parallel with `main` instead of in four rounds of `import()` after it.
 * Reads the metafile `ng build --stats-json` writes beside the output.
 *
 *   node scripts/preload-first-page.mts
 *
 * The account and privacy pages, the account menu panel, the snack bar and
 * the dialogs stay lazy: they are dynamic imports this never follows.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { firstPageChunks, parseMetafile, withModulePreloads } from './first-page-preloads.mts';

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

const DIST = resolve(import.meta.dirname, '../dist/web');
const INDEX = resolve(DIST, 'browser/index.html');

const metafile = parseMetafile(JSON.parse(readFileSync(resolve(DIST, 'browser-stats.json'), 'utf8')));
const chunks = firstPageChunks(metafile, FIRST_PAGE_ENTRIES);
writeFileSync(INDEX, withModulePreloads(readFileSync(INDEX, 'utf8'), chunks));

const bytes = chunks.reduce((sum, file) => sum + readFileSync(resolve(DIST, 'browser', file)).length, 0);
process.stdout.write(`preload-first-page: ${chunks.length} chunks, ${(bytes / 1000).toFixed(2)} kB raw\n`);
