// PreToolUse guard for every session and agent in this repo: a large file is
// read by section, never whole.
//
// Every model call re-reads the whole context, so a file read once is paid
// for on every later step. A 250 KB checklist read early in a session is
// re-sent on every call that follows.
//
// Denies a Read without `limit` of a file above LIMIT_BYTES, and a bare
// `cat`/`less`/`more` of one in Bash, with a reason that says how to read it
// instead. Anything with a limit, a grep, a sed range or a head/tail passes.
//
// Fails open: this is a cost guard, not a security boundary — if it crashes,
// the call goes through.

import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const LIMIT_BYTES = 64 * 1024;

function tooBig(file, cwd) {
    try {
        const size = statSync(path.resolve(cwd, file)).size;
        return size > LIMIT_BYTES ? size : 0;
    } catch {
        return 0;
    }
}

function advice(file, size) {
    const name = path.basename(file);
    return (
        `big-file-guard: ${name} is ${Math.round(size / 1024)} KB — read it by section, not whole. ` +
        `Find the part first (\`grep -n "^## " ${name}\` or grep for the §/term), ` +
        `then Read with offset + limit (or \`sed -n 'A,Bp'\`).`
    );
}

function check(input) {
    const cwd = input.cwd || process.cwd();
    const args = input.tool_input || {};

    if (input.tool_name === 'Read') {
        if (args.limit || args.pages) return null;
        const file = String(args.file_path || '');
        if (/\.(png|jpe?g|gif|webp|pdf|ipynb)$/i.test(file)) return null;
        const size = tooBig(file, cwd);
        return size ? advice(file, size) : null;
    }

    if (input.tool_name === 'Bash') {
        const command = String(args.command || '');
        // Only a plain dump: `cat file`, `less file`, `more file` with nothing
        // narrowing it afterwards. Pipes into head/tail/grep/sed/wc are fine.
        for (const segment of command.split(/&&|;|\|\|/)) {
            const match = /^\s*(cat|less|more)\s+([^|<>&;]+?)\s*$/.exec(segment);
            if (!match) continue;
            for (const file of match[2].split(/\s+/).filter(word => !word.startsWith('-'))) {
                const size = tooBig(file.replace(/^['"]|['"]$/g, ''), cwd);
                if (size) return advice(file, size);
            }
        }
    }

    return null;
}

try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const reason = check(input);
    if (reason) {
        process.stdout.write(
            JSON.stringify({
                hookSpecificOutput: {
                    hookEventName: 'PreToolUse',
                    permissionDecision: 'deny',
                    permissionDecisionReason: reason,
                },
            }),
        );
    }
} catch {
    // fail open
}
process.exit(0);
