// PreToolUse guard for the qa-tester agent — wired in its frontmatter, so it
// runs only while that agent does.
//
// The agent is a black-box tester: its oracle is the spec, never the code.
// A rule in the prompt alone does not hold — "just to understand the
// endpoint" a model opens the controller and then tests what it read. So
// reading is an allowlist, not a blocklist:
//
//   docs/specs/**                 (except plan.md and tasks.md — the HOW)
//   docs/adr/**
//   .qa/**                         (env.md, reports, scratch scripts)
//
// This stops accidental peeking; it is not a sandbox against an adversary.

import { readFileSync } from 'node:fs';
import path from 'node:path';

const ALLOWED = ['docs/specs', 'docs/adr', '.qa'];
const HIDDEN_DOCS = new Set(['plan.md', 'tasks.md']);

const BASH_RULES = [
    [/\bgit\b/, 'git is off limits: history and diffs show the implementation'],
    [/(^|[\s'"=:/\\])(apps|packages|src|test|scripts)[\\/]/, 'source trees are off limits'],
    [/plan\.md|tasks\.md|HANDOFF|CLAUDE\.md|\.claude/i, 'implementation notes are off limits'],
    [/\b(rg|find|grep\s+(-\S*\s+)*-\S*[rR])\b/, 'no recursive search in Bash — use Grep/Glob with a path'],
    [/\bcat\s+[^|]*\.(ts|js|mjs|json)\b/, 'reading source or config files is off limits'],
];

function checkPath(raw, projectDir) {
    if (!raw) return 'no path given';
    const relative = path.relative(projectDir, path.resolve(projectDir, raw)).split(path.sep).join('/');
    if (HIDDEN_DOCS.has(path.posix.basename(relative).toLowerCase())) {
        return 'plan.md and tasks.md describe the implementation; test against spec.md and the OpenAPI document';
    }
    const allowed = ALLOWED.some(root => relative === root || relative.startsWith(`${root}/`));
    return allowed ? null : `${raw} is outside what QA may read (${ALLOWED.join(', ')})`;
}

function check(input) {
    const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    const args = input.tool_input || {};
    switch (input.tool_name) {
        case 'Read':
            return checkPath(args.file_path, projectDir);
        case 'Grep':
        case 'Glob':
            return args.path ? checkPath(args.path, projectDir) : 'Grep/Glob need an explicit `path` QA may read';
        case 'Bash': {
            const command = String(args.command || '');
            const hit = BASH_RULES.find(([pattern]) => pattern.test(command));
            return hit ? hit[1] : null;
        }
        default:
            return null;
    }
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
                    permissionDecisionReason: `qa-guard: ${reason}`,
                },
            }),
        );
    }
} catch {
    // fail open
}
process.exit(0);
