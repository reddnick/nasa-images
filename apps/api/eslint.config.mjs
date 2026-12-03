import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import importX from 'eslint-plugin-import-x';
import unusedImports from 'eslint-plugin-unused-imports';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
    { ignores: ['dist/**', 'coverage/**'] },
    {
        files: ['**/*.ts'],
        extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked, prettier],
        languageOptions: {
            globals: globals.node,
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        plugins: { 'import-x': importX, 'unused-imports': unusedImports },
        rules: {
            'import-x/order': [
                'error',
                {
                    groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
                    'newlines-between': 'always',
                    alphabetize: { order: 'asc', caseInsensitive: true },
                },
            ],
            'unused-imports/no-unused-imports': 'error',

            // Nest's Logger is the only sanctioned output: a console write
            // bypasses log levels and structure.
            'no-console': 'error',

            // Env is read in one place, validated at startup (apps/api/CLAUDE.md).
            'no-restricted-properties': [
                'error',
                { object: 'process', property: 'env', message: 'Read config through ConfigService (src/config).' },
            ],

            // NOT `consistent-type-imports`: Nest resolves constructor
            // dependencies from `design:paramtypes`, which needs a value
            // import. Turning a provider import into `import type` breaks DI
            // at runtime with no compile error.

            '@typescript-eslint/explicit-function-return-type': [
                'error',
                { allowExpressions: true, allowTypedFunctionExpressions: true },
            ],
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-floating-promises': 'error',
            'no-shadow': 'off',
            '@typescript-eslint/no-shadow': 'error',
            eqeqeq: ['error', 'always'],
        },
    },
    {
        files: ['src/config/**/*.ts'],
        rules: { 'no-restricted-properties': 'off' },
    },
    {
        files: ['**/*.spec.ts', 'test/**/*.ts'],
        rules: {
            // supertest bodies are `any` by design; the assertions type them.
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            '@typescript-eslint/unbound-method': 'off',
            'no-restricted-properties': 'off',
        },
    },
);
