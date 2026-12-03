// Root config: repo tooling only (scripts/, .claude/hooks/, config files).
// Each app lints itself with its own eslint.config.mjs (`pnpm -r lint`).
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig(
    { ignores: ['apps/**', 'packages/**', '**/node_modules/**', '**/dist/**', '.qa/**'] },
    {
        files: ['**/*.{js,mjs,cjs}'],
        extends: [js.configs.recommended, prettier],
        languageOptions: { globals: globals.node },
        rules: {
            'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
            eqeqeq: ['error', 'always'],
        },
    },
);
