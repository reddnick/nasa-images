import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';

/** The rules these fixtures prove; both read syntax and paths only, never types. */
const RULES_UNDER_TEST = new Set(['no-restricted-syntax', 'import-x/no-restricted-paths']);

/**
 * Failing fixtures for the app's own lint rules (docs/specs/platform/pwa/plan.md «Core › Lint rule»):
 * each snippet is linted as if it lived at `filePath`, with the real `eslint.config.mjs`, and must
 * be refused for the rule's reason — so a rule that silently stops matching fails `pnpm test`.
 * The snippets exist only in memory, where the TypeScript project service cannot see them, so
 * they are parsed without type information and only the rules under test run.
 */
const eslint = new ESLint({
    cwd: dirname(dirname(fileURLToPath(import.meta.url))),
    overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
    ruleFilter: ({ ruleId }) => RULES_UNDER_TEST.has(ruleId),
});

async function messagesFor(filePath: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath });
    return (result?.messages ?? []).map(message => `${message.ruleId ?? 'parser'}: ${message.message}`);
}

describe('eslint.config.mjs', () => {
    it('FR-029: refuses asking the browser to persist storage', async () => {
        const messages = await messagesFor(
            'src/app/core/offline/persist.fixture.ts',
            'export async function protect(view: Window): Promise<boolean> {\n' +
                '    return view.navigator.storage.persist();\n' +
                '}\n',
        );
        assert.deepEqual(messages, ['no-restricted-syntax: FR-029: never ask the browser to persist storage']);
    });

    it('FR-029: refuses it through a variable named storage too', async () => {
        const messages = await messagesFor(
            'src/app/core/offline/persist.fixture.ts',
            'export async function protect(view: Window): Promise<boolean> {\n' +
                '    const storage = view.navigator.storage;\n' +
                '    return storage.persist();\n' +
                '}\n',
        );
        assert.deepEqual(messages, ['no-restricted-syntax: FR-029: never ask the browser to persist storage']);
    });

    it('FR-029: leaves the history and annotations effects named persist alone', async () => {
        const messages = await messagesFor(
            'src/app/features/search/state/persist.fixture.ts',
            'declare const historyEffects: { persist(): void };\nhistoryEffects.persist();\n',
        );
        assert.deepEqual(messages, []);
    });

    it('FR-029: still allows asking whether storage is persisted', async () => {
        const messages = await messagesFor(
            'src/app/core/offline/persisted.fixture.ts',
            'export async function isProtected(view: Window): Promise<boolean> {\n' +
                '    return view.navigator.storage.persisted();\n' +
                '}\n',
        );
        assert.deepEqual(messages, []);
    });

    it('refuses a deep import into another domain from features/platform', async () => {
        const messages = await messagesFor(
            'src/app/features/platform/state/platform.fixture.ts',
            "export { syncFeature } from '../../sync/state/sync.reducer';\n",
        );
        assert.deepEqual(messages, [
            'import-x/no-restricted-paths: Unexpected path "../../sync/state/sync.reducer" imported in restricted zone. ' +
                'Another domain is imported only through its index.ts.',
        ]);
    });

    it('lets features/platform import account, search, annotations and sync through their index.ts', async () => {
        const messages = await messagesFor(
            'src/app/features/platform/state/platform.fixture.ts',
            "export * as account from '../../account';\n" +
                "export * as annotations from '../../annotations';\n" +
                "export * as search from '../../search';\n" +
                "export * as sync from '../../sync';\n",
        );
        assert.deepEqual(messages, []);
    });
});
