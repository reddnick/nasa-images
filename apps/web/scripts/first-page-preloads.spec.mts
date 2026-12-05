import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    firstPageChunks,
    type Metafile,
    parseMetafile,
    withModulePreloads,
    withInputs,
} from './first-page-preloads.mts';

/**
 * A build shaped like the app's: `main` loads the lazy parent's three entries and the account page
 * with `import()`; the entries share chunks; the search page is a further `import()` of the search entry.
 */
const METAFILE: Metafile = {
    outputs: {
        'main-M.js': {
            entryPoint: 'src/main.ts',
            imports: [
                { path: 'chunk-INITIAL.js', kind: 'import-statement' },
                { path: 'chunk-SEARCH.js', kind: 'dynamic-import' },
                { path: 'chunk-SYNC.js', kind: 'dynamic-import' },
                { path: 'chunk-ACCOUNT.js', kind: 'dynamic-import' },
            ],
        },
        'chunk-INITIAL.js': { imports: [] },
        'chunk-SEARCH.js': {
            entryPoint: 'src/app/features/search/index.ts',
            imports: [
                { path: 'chunk-SHARED.js', kind: 'import-statement' },
                { path: 'main-M.js', kind: 'import-statement' },
                { path: 'chunk-PAGE.js', kind: 'dynamic-import' },
            ],
        },
        'chunk-SYNC.js': {
            entryPoint: 'src/app/features/sync/index.ts',
            imports: [
                { path: 'chunk-SHARED.js', kind: 'import-statement' },
                { path: 'chunk-SNACK.js', kind: 'dynamic-import' },
            ],
        },
        'chunk-SHARED.js': {
            imports: [
                { path: 'chunk-INITIAL.js', kind: 'import-statement' },
                { path: 'chunk-DEEP.js', kind: 'import-statement' },
            ],
        },
        'chunk-DEEP.js': { imports: [] },
        'chunk-PAGE.js': {
            entryPoint: 'src/app/features/search/pages/search/search.page.ts',
            imports: [{ path: 'chunk-FORMS.js', kind: 'import-statement' }],
        },
        'chunk-FORMS.js': { imports: [] },
        'chunk-SNACK.js': { entryPoint: 'snack-bar.mjs', imports: [] },
        'chunk-ACCOUNT.js': { entryPoint: 'src/app/features/account/pages/account/account.page.ts', imports: [] },
        'styles-S.css': { imports: [] },
    },
};

const ENTRIES = [
    'src/app/features/search/index.ts',
    'src/app/features/sync/index.ts',
    'src/app/features/search/pages/search/search.page.ts',
];

describe('firstPageChunks', () => {
    it('lists each entry and everything it imports statically, entries first', () => {
        assert.deepEqual(firstPageChunks(METAFILE, ENTRIES), [
            'chunk-SEARCH.js',
            'chunk-SYNC.js',
            'chunk-PAGE.js',
            'chunk-SHARED.js',
            'chunk-FORMS.js',
            'chunk-DEEP.js',
        ]);
    });

    it('leaves out what the page loads anyway: main and its static imports', () => {
        const chunks = firstPageChunks(METAFILE, ENTRIES);
        assert.ok(!chunks.includes('main-M.js'));
        assert.ok(!chunks.includes('chunk-INITIAL.js'));
    });

    it('never follows a dynamic import out of an entry: those stay lazy (snack bar, account pages)', () => {
        const chunks = firstPageChunks(METAFILE, ENTRIES);
        assert.ok(!chunks.includes('chunk-SNACK.js'));
        assert.ok(!chunks.includes('chunk-ACCOUNT.js'));
    });

    it('fails, naming the entry, when an entry has no output — a renamed file must not drop its preload in silence', () => {
        assert.throws(
            () => firstPageChunks(METAFILE, [...ENTRIES, 'src/app/features/gone/index.ts']),
            /src\/app\/features\/gone\/index\.ts/,
        );
    });

    it('fails when the metafile has no main entry', () => {
        const { 'main-M.js': _, ...outputs } = METAFILE.outputs;
        assert.throws(() => firstPageChunks({ outputs }, ENTRIES), /src\/main\.ts/);
    });
});

describe('withModulePreloads', () => {
    const HTML =
        '<!doctype html><html><head><link rel="modulepreload" href="chunk-INITIAL.js"></head>' +
        '<body><app-root></app-root><script src="main-M.js" type="module"></script></body></html>';

    it('adds one modulepreload link per chunk after the main script, so main is asked for first', () => {
        const html = withModulePreloads(HTML, ['chunk-SEARCH.js', 'chunk-PAGE.js']);
        assert.equal(
            html,
            '<!doctype html><html><head><link rel="modulepreload" href="chunk-INITIAL.js"></head>' +
                '<body><app-root></app-root><script src="main-M.js" type="module"></script>' +
                '<link rel="modulepreload" href="chunk-SEARCH.js"><link rel="modulepreload" href="chunk-PAGE.js"></body></html>',
        );
    });

    it('skips a chunk the page already preloads, so a second run changes nothing', () => {
        const once = withModulePreloads(HTML, ['chunk-INITIAL.js', 'chunk-SEARCH.js']);
        assert.equal(once.match(/href="chunk-INITIAL\.js"/g)?.length, 1);
        assert.equal(withModulePreloads(once, ['chunk-INITIAL.js', 'chunk-SEARCH.js']), once);
    });

    it('fails when the page has no body to add to', () => {
        assert.throws(() => withModulePreloads('<html></html>', ['chunk-SEARCH.js']), /<\/body>/);
    });
});

describe('parseMetafile', () => {
    it('reads the outputs, their entry points and imports', () => {
        assert.deepEqual(parseMetafile(JSON.parse(JSON.stringify(METAFILE))), METAFILE);
    });

    it('refuses a file that is not an esbuild metafile', () => {
        assert.throws(() => parseMetafile({ outputs: { 'main-M.js': { imports: 'none' } } }), /metafile/);
        assert.throws(() => parseMetafile([]), /metafile/);
    });
});

describe('withInputs', () => {
    const BUILD: Metafile = {
        outputs: {
            'main-M.js': { entryPoint: 'src/main.ts', imports: [], inputs: { 'src/main.ts': {} } },
            'chunk-SEARCH.js': {
                imports: [],
                inputs: { 'node_modules/@angular/cdk/fesm2022/overlay.mjs': {}, 'src/app/search.ts': {} },
            },
            'chunk-DIALOG.js': {
                imports: [],
                inputs: { 'node_modules/@angular/material/fesm2022/dialog.mjs': {} },
            },
        },
    };

    it('perf item 4: names the chunks of a list that hold a module matching the pattern, with the module', () => {
        assert.deepEqual(
            withInputs(BUILD, ['main-M.js', 'chunk-SEARCH.js', 'chunk-DIALOG.js'], /fesm2022\/dialog\.mjs$/),
            ['chunk-DIALOG.js (node_modules/@angular/material/fesm2022/dialog.mjs)'],
        );
    });

    it('perf item 4: is empty when the dialog code is not on the list', () => {
        assert.deepEqual(withInputs(BUILD, ['main-M.js', 'chunk-SEARCH.js'], /fesm2022\/dialog\.mjs$/), []);
    });
});
