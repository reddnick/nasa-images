// PostToolUse hook: runs Prettier on every file Claude writes or edits, so
// the agent never spends a turn on formatting and a diff never mixes logic
// with whitespace.
//
// Uses the repository's own Prettier (node_modules/.bin) so the version and
// config match `pnpm format`. Skips files Prettier does not handle, files
// outside the project, and everything when Prettier is not installed yet.
//
// Fails open: a formatting problem must never block or fail an edit.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FORMATTED = /\.(ts|mts|cts|js|mjs|cjs|json|html|scss|css|md|ya?ml)$/i;

try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    const file = path.resolve(projectDir, String(input.tool_input?.file_path || ''));
    const prettier = path.join(projectDir, 'node_modules', '.bin', 'prettier');

    const inProject = file.startsWith(projectDir + path.sep);
    if (inProject && FORMATTED.test(file) && existsSync(file) && existsSync(prettier)) {
        spawnSync(prettier, ['--write', '--ignore-unknown', '--log-level', 'silent', file], {
            cwd: projectDir,
            timeout: 15_000,
            stdio: 'ignore',
        });
    }
} catch {
    // fail open
}
process.exit(0);
