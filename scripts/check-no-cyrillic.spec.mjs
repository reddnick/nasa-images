import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { findCyrillic, scanTrackedFiles } from './check-no-cyrillic.mjs';

// Cyrillic test input is built from code points: this file must pass the guard too.
const MOON = String.fromCodePoint(0x43b, 0x443, 0x43d, 0x430);

describe('findCyrillic', () => {
    it('names every line with a Cyrillic character, numbered from 1', () => {
        const text = `first line\nthe ${MOON} line\nlast line ${MOON}\n`;
        assert.deepEqual(
            findCyrillic('notes.md', Buffer.from(text)).map(hit => hit.line),
            [2, 3],
        );
    });

    it('finds Cyrillic letters outside the basic block too', () => {
        assert.equal(findCyrillic('a.ts', Buffer.from(String.fromCodePoint(0x1c80))).length, 1);
        assert.equal(findCyrillic('a.ts', Buffer.from(String.fromCodePoint(0x500))).length, 1);
    });

    it('lets Latin, Greek, CJK and emoji through', () => {
        assert.deepEqual(findCyrillic('a.ts', Buffer.from('moon φεγγάρι 月球 🌕 Ünïcode')), []);
    });

    it('skips binary files and lockfiles', () => {
        assert.deepEqual(findCyrillic('favicon.ico', Buffer.from([0, 1, 2, ...Buffer.from(MOON)])), []);
        assert.deepEqual(findCyrillic('pnpm-lock.yaml', Buffer.from(MOON)), []);
        assert.deepEqual(findCyrillic('apps/web/package-lock.json', Buffer.from(MOON)), []);
    });
});

describe('scanTrackedFiles', () => {
    const repo = mkdtempSync(join(tmpdir(), 'check-no-cyrillic-'));
    after(() => rmSync(repo, { recursive: true, force: true }));

    const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
    git('init', '-q');
    writeFileSync(join(repo, 'clean.md'), 'all English\n');
    writeFileSync(join(repo, 'dirty.ts'), `// ${MOON}\nconst x = 1;\n`);
    writeFileSync(join(repo, 'untracked.md'), `${MOON}\n`);
    git('add', 'clean.md', 'dirty.ts');

    it('reports only tracked files, with path and line', () => {
        const hits = scanTrackedFiles(repo);
        assert.deepEqual(
            hits.map(hit => `${hit.path}:${hit.line}`),
            ['dirty.ts:1'],
        );
    });

    it('passes a repository with no Cyrillic text', () => {
        git('rm', '-q', '--cached', 'dirty.ts');
        assert.deepEqual(scanTrackedFiles(repo), []);
    });
});
