/**
 * Perf item 1 (web performance audit 2026-12-04): the first page's lazy
 * chunks, found in the build's esbuild metafile (`ng build --stats-json`),
 * and the `<link rel="modulepreload">` tags that let the browser fetch them
 * alongside `main` instead of one round of imports after another.
 * Pure functions; `preload-first-page.mts` applies them to the build.
 */
import * as z from 'zod/mini';

/** The part of esbuild's metafile this reads: each output's entry point and imports. */
export interface Metafile {
    readonly outputs: Readonly<
        Record<
            string,
            {
                readonly entryPoint?: string;
                readonly imports: readonly { readonly path: string; readonly kind: string }[];
                /** Source modules bundled into the output, by path. */
                readonly inputs?: Readonly<Record<string, unknown>>;
            }
        >
    >;
}

const MAIN_ENTRY = 'src/main.ts';

/**
 * What every page loads before it can paint, in `app.routes.ts` order: the lazy parent's four domains.
 * Keep in step with `app.routes.ts` — a missing entry fails the build; a new one left out here only
 * loses its preload.
 */
const LAZY_PARENT = [
    'src/app/features/search/index.ts',
    'src/app/features/annotations/index.ts',
    'src/app/features/sync/index.ts',
    // platform/pwa: the fourth import of the lazy parent (`app.routes.ts`); without its preload the first
    // page waited one more round trip for it (SC-002, T697).
    'src/app/features/platform/index.ts',
] as const;

/** `/` and `/search` (`search.routes.ts`). */
const SEARCH_PAGE = [...LAZY_PARENT, 'src/app/features/search/pages/search/search.page.ts'];

/** `/privacy` (`account.routes.ts` → `PRIVACY_ROUTES`). */
const PRIVACY_PAGE = [
    ...LAZY_PARENT,
    'src/app/features/account/index.ts',
    'src/app/features/account/pages/privacy-policy/privacy-policy.page.ts',
];

/**
 * platform/prerender FR-012: the entries each HTML file of the build preloads. The prebuilt pages get
 * what their own address draws; `index.csr.html` (every other address, FR-004) keeps what the client
 * index preloaded before prerender, and so does `index.html` in a build without prerender (the `csr`
 * baseline). Angular adds `modulepreload` links for a prerendered route's own lazy chunks, but never
 * for the lazy parent's four imports.
 */
export const PAGE_ENTRIES: Readonly<Record<string, readonly string[]>> = {
    'index.html': SEARCH_PAGE,
    'search/index.html': SEARCH_PAGE,
    'privacy/index.html': PRIVACY_PAGE,
    'index.csr.html': SEARCH_PAGE,
};

const metafileSchema = z.object({
    outputs: z.record(
        z.string(),
        z.object({
            entryPoint: z.optional(z.string()),
            imports: z.array(z.object({ path: z.string(), kind: z.string() })),
            inputs: z.optional(z.record(z.string(), z.unknown())),
        }),
    ),
});

/** The metafile `ng build --stats-json` wrote, checked before anything trusts its shape. */
export function parseMetafile(json: unknown): Metafile {
    const parsed = metafileSchema.safeParse(json);
    if (!parsed.success) throw new Error(`not an esbuild metafile: ${z.prettifyError(parsed.error)}`);
    return parsed.data;
}

/**
 * The output of each of `entries` (source paths, as in the metafile) and every output they import
 * statically, entries first and then breadth-first — without `main` and what `main` imports
 * statically, which the page loads anyway. Dynamic imports are not followed: what an entry loads
 * on demand stays lazy. Throws when an entry or `main` has no output.
 */
export function firstPageChunks(metafile: Metafile, entries: readonly string[]): string[] {
    const loadedAnyway = new Set(initialChunks(metafile));
    return staticClosure(
        metafile,
        entries.map(entry => outputOf(metafile, entry)),
    ).filter(file => !loadedAnyway.has(file));
}

/**
 * The chunks to preload for each of `pages` (HTML files under the output folder), by `PAGE_ENTRIES`.
 * Throws for a page it has no entries for, so a new prebuilt page cannot lose its preloads in silence.
 */
export function preloadsByPage(metafile: Metafile, pages: readonly string[]): Map<string, string[]> {
    return new Map(
        pages.map(page => {
            const entries = PAGE_ENTRIES[page];
            if (!entries) throw new Error(`no preload entries for ${page} — add it to PAGE_ENTRIES`);
            return [page, firstPageChunks(metafile, entries)];
        }),
    );
}

/** `main` and every output it imports statically: what `index.html` loads before any preload. */
export function initialChunks(metafile: Metafile): string[] {
    return staticClosure(metafile, [outputOf(metafile, MAIN_ENTRY)]);
}

/**
 * Each of `files` that bundles a source module matching `pattern`, as `file (module)` — a guard
 * that code meant to load later (perf item 4: the dialogs) has not crept onto the first page.
 */
export function withInputs(metafile: Metafile, files: readonly string[], pattern: RegExp): string[] {
    return files.flatMap(file =>
        Object.keys(metafile.outputs[file]?.inputs ?? {})
            .filter(input => pattern.test(input))
            .map(input => `${file} (${input})`),
    );
}

function outputOf(metafile: Metafile, entry: string): string {
    const found = Object.entries(metafile.outputs).find(([, output]) => output.entryPoint === entry);
    if (!found) throw new Error(`no output has the entry point ${entry}`);
    return found[0];
}

function staticClosure(metafile: Metafile, roots: readonly string[]): string[] {
    const seen = new Set<string>(roots);
    const queue = [...roots];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
        for (const imported of metafile.outputs[file]?.imports ?? []) {
            if (imported.kind !== 'import-statement' || seen.has(imported.path)) continue;
            seen.add(imported.path);
            queue.push(imported.path);
        }
    }
    return [...seen];
}

/**
 * `html` with a modulepreload link for each of `files` it does not preload yet, added at the end of
 * the body — after the main script, so the browser asks for `main` first.
 */
export function withModulePreloads(html: string, files: readonly string[]): string {
    const bodyEnd = html.lastIndexOf('</body>');
    if (bodyEnd < 0) throw new Error('the page has no </body> to add the preloads to');
    const links = files
        .filter(file => !html.includes(`<link rel="modulepreload" href="${file}">`))
        .map(file => `<link rel="modulepreload" href="${file}">`)
        .join('');
    return html.slice(0, bodyEnd) + links + html.slice(bodyEnd);
}

/**
 * platform/prerender FR-012, SC-007: `html` (a prebuilt page) with a modulepreload link for each of
 * `files` — `main` first — at the top of its head: right after `<base href>`, or after the charset when the
 * page has none. A prebuilt page's head is most of the file (the inline critical CSS), so links at the end
 * of the body would start these downloads only once the whole page has arrived; measured, that put the
 * signed-in email 15–30 ms after the client-only build's. A link already elsewhere in the page (Angular
 * writes one for a route's own chunk) is moved.
 *
 * After `<base>`, not before it (QA 2026-12-06 BUG 2): the hrefs stay relative like every other URL the
 * build writes, so they resolve against the base — before it, on `/search/` they resolved under the path
 * and 404ed. Root-absolute hrefs would also work, but would break the day the app moves under a base path.
 */
export function withHeadModulePreloads(html: string, files: readonly string[]): string {
    const link = (file: string): string => `<link rel="modulepreload" href="${file}">`;
    const anchor = /<base\b[^>]*>/i.exec(html) ?? /<head\b[^>]*>(\s*<meta charset="[^"]*">)?/i.exec(html);
    if (!anchor) throw new Error('the page has no <head> to add the preloads to');
    const at = anchor.index + anchor[0].length;
    const without = (text: string): string =>
        files.reduce((rest, file) => rest.replaceAll(`${link(file)}\n`, '').replaceAll(link(file), ''), text);
    return without(html.slice(0, at)) + files.map(link).join('') + without(html.slice(at));
}
