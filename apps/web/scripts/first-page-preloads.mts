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
