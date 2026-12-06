// Fails when a tracked text file holds a Cyrillic character (owner, 2026-12-06:
// no Ukrainian in the repository; the owner's words are recorded in English and
// test data that needs non-Latin letters uses another script, e.g. Greek).
// Runs in `pnpm lint`, so `pnpm verify` and CI catch it.
//
//   node scripts/check-no-cyrillic.mjs
//
// Binary files (a NUL byte in the first 8 000 bytes) and lockfiles are skipped:
// neither is text anyone writes. A file deleted but not yet staged is skipped.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CYRILLIC = /\p{Script=Cyrillic}/u;
const LOCKFILES = new Set(['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']);
const BINARY_SNIFF_BYTES = 8000;

/** The lines (from 1) of a file's content that hold a Cyrillic character; none for a binary file or a lockfile. */
export function findCyrillic(path, content) {
    if (LOCKFILES.has(basename(path))) return [];
    if (content.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return [];
    return content
        .toString('utf8')
        .split('\n')
        .flatMap((text, index) => (CYRILLIC.test(text) ? [{ path, line: index + 1, text: text.trim() }] : []));
}

/** Every Cyrillic line of the files git tracks in `cwd`. */
export function scanTrackedFiles(cwd) {
    const paths = execFileSync('git', ['ls-files', '-z'], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        .split('\0')
        .filter(path => path.length > 0);
    return paths.flatMap(path => {
        let content;
        try {
            content = readFileSync(join(cwd, path));
        } catch {
            return [];
        }
        return findCyrillic(path, content);
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const hits = scanTrackedFiles(process.cwd());
    if (hits.length > 0) {
        for (const hit of hits) process.stderr.write(`${hit.path}:${hit.line}: ${hit.text.slice(0, 120)}\n`);
        process.stderr.write(
            `\n${hits.length} line(s) with Cyrillic text. Translate the text into English; use another script (e.g. Greek) for non-Latin test data.\n`,
        );
        process.exit(1);
    }
}
