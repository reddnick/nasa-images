/**
 * A step of `pnpm build` (perf item 1, revisited by platform/prerender
 * FR-012): every HTML file of the build — the prebuilt `/`, `/search` and
 * `/privacy`, and `index.csr.html` for every other address — preloads the
 * lazy chunks its first page needs, so they download in parallel with
 * `main` instead of in rounds of `import()` after it. Angular adds links for
 * a prerendered route's own lazy chunks, never for the lazy parent's three
 * imports; links already there are not repeated. On a prebuilt page the
 * links, `main` first, open the head (T834). Reads the metafile
 * `ng build --stats-json` writes beside the output.
 *
 *   node scripts/preload-first-page.mts
 *
 * The account pages, the account menu panel, the snack bar and the dialogs
 * stay lazy: they are dynamic imports this never follows. The build fails if
 * Material's dialog code reaches any page's first load (perf item 4).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import {
    initialChunks,
    parseMetafile,
    preloadsByPage,
    withHeadModulePreloads,
    withInputs,
    withModulePreloads,
} from './first-page-preloads.mts';

/** Material's and the CDK's dialog modules (perf item 4). */
const DIALOG_CODE = /@angular\/(material|cdk)\/fesm2022\/dialog\.mjs$/;

const DIST = resolve(import.meta.dirname, '../dist/web');
const BROWSER = resolve(DIST, 'browser');

const metafile = parseMetafile(JSON.parse(readFileSync(resolve(DIST, 'browser-stats.json'), 'utf8')));
const pages = readdirSync(BROWSER, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
    .map(entry => relative(BROWSER, join(entry.parentPath, entry.name)).split('\\').join('/'))
    .sort();

for (const [page, chunks] of preloadsByPage(metafile, pages)) {
    // Perf item 4: Material's dialog code loads on the first dialog (`LazyDialog`), never with a first page.
    const dialogCode = withInputs(metafile, [...initialChunks(metafile), ...chunks], DIALOG_CODE);
    if (dialogCode.length > 0) {
        throw new Error(
            `dialog code is on the first load of ${page} — open dialogs through LazyDialog, never import them statically:\n  ${dialogCode.join('\n  ')}`,
        );
    }
    const file = resolve(BROWSER, page);
    const html = readFileSync(file, 'utf8');
    // A prebuilt page's head is most of the file (its inline critical CSS): its preloads, `main` first, go at
    // the top of the head. A client index is small: its links follow `main` at the end of the body.
    const isPrebuilt = html.includes('ng-server-context="ssg"');
    writeFileSync(
        file,
        isPrebuilt
            ? withHeadModulePreloads(html, [...initialChunks(metafile), ...chunks])
            : withModulePreloads(html, chunks),
    );
    const bytes = chunks.reduce((sum, chunk) => sum + readFileSync(resolve(BROWSER, chunk)).length, 0);
    process.stdout.write(`preload-first-page: ${page}: ${chunks.length} chunks, ${(bytes / 1000).toFixed(2)} kB raw\n`);
}
