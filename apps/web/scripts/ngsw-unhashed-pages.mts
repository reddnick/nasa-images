/**
 * The last step of `pnpm build` (docs/specs/platform/pwa/plan.md «Service worker»; production
 * 2026-12-07): takes the HTML pages out of `ngsw.json`'s hash table.
 *
 * Netlify's free plan appends its badge to every HTML answer (a comment and a script after
 * `</html>`, with the site's id in it), so the HTML the worker downloads never has the hash the
 * build wrote, and the Angular worker refuses the whole version (`Hash mismatch`, then
 * `EXISTING_CLIENTS_ONLY`). Any host or proxy that touches HTML does the same. Without a hash a
 * page stays in its `prefetch` group: the worker still downloads it at install, in the same
 * all-or-nothing step as the scripts, and stores it in that version's cache, but takes its content
 * as served (`AssetGroup.cacheBustedFetchFromNetwork` checks only URLs in the hash table).
 *
 * An unhashed file is served from the cache and revalidated when its `Cache-Control` says it is
 * stale (`needToRevalidate`). The deploy gives HTML `no-cache, max-age=31536000`: browsers
 * revalidate it on every use (`no-cache`), while the worker reads only the `max-age` and keeps the
 * page it installed with its version — it never swaps in a newer deployment's page that names
 * scripts the version does not hold (scripts/deploy/netlify-files.mjs).
 *
 * The version still changes with every build: the manifest's `timestamp` does.
 *
 *   node scripts/ngsw-unhashed-pages.mts [ngsw.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import * as z from 'zod/mini';

const manifestSchema = z.looseObject({
    index: z.string(),
    assetGroups: z.array(z.looseObject({ name: z.string(), installMode: z.string(), urls: z.array(z.string()) })),
    hashTable: z.record(z.string(), z.string()),
});

const PAGE = /\.html$/;

export interface UnhashedPages {
    /** The manifest without the pages' hashes; every other field as it was, in the same order. */
    readonly manifest: Record<string, unknown>;
    /** The pages whose hashes were dropped, sorted. */
    readonly pages: readonly string[];
}

/** `ngsw.json` without the hashes of its HTML pages. Throws when a page or the index would not be prefetched. */
export function withUnhashedPages(input: unknown): UnhashedPages {
    const parsed = manifestSchema.safeParse(input);
    if (!parsed.success || typeof input !== 'object' || input === null) {
        throw new Error(`not an ngsw.json: ${parsed.success ? 'not an object' : z.prettifyError(parsed.error)}`);
    }
    const manifest = parsed.data;
    const prefetched = new Set(
        manifest.assetGroups.filter(group => group.installMode === 'prefetch').flatMap(group => group.urls),
    );
    if (!prefetched.has(manifest.index)) {
        throw new Error(`the index ${manifest.index} is in no prefetch asset group: the app could not start offline`);
    }
    const pages = Object.keys(manifest.hashTable)
        .filter(url => PAGE.test(url))
        .sort();
    const lazy = pages.filter(url => !prefetched.has(url));
    if (lazy.length > 0) {
        throw new Error(
            `${lazy.join(', ')}: not in a prefetch asset group — without a hash a page must be downloaded at install`,
        );
    }
    const hashTable = Object.fromEntries(Object.entries(manifest.hashTable).filter(([url]) => !PAGE.test(url)));
    // From the input, not the parsed copy: the schema would move the fields it names to the front.
    return {
        manifest: Object.fromEntries(
            Object.entries(input).map(([key, value]) => [key, key === 'hashTable' ? hashTable : value]),
        ),
        pages,
    };
}

if (import.meta.main) {
    const file = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../dist/web/browser/ngsw.json'));
    const { manifest, pages } = withUnhashedPages(JSON.parse(readFileSync(file, 'utf8')));
    writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    process.stdout.write(`ngsw-unhashed-pages: ${pages.length} pages prefetched without a hash: ${pages.join(', ')}\n`);
}
