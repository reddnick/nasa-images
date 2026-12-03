// packages/contracts: plain TypeScript shared by apps/web and apps/api — no
// Angular, no Nest. Same TypeScript rules as the apps (root CLAUDE.md → TypeScript).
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
            // Both apps import this package: nothing framework-specific may leak in.
            'no-restricted-imports': [
                'error',
                {
                    paths: [{ name: 'zod', message: "Use 'zod/mini': it tree-shakes in the web bundle." }],
                    patterns: [
                        {
                            group: ['@angular/*', '@nestjs/*', '@ngrx/*', 'rxjs', 'rxjs/*'],
                            message: 'Contracts stay framework-free.',
                        },
                    ],
                },
            ],
            'unused-imports/no-unused-imports': 'error',
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/explicit-function-return-type': [
                'error',
                { allowExpressions: true, allowTypedFunctionExpressions: true },
            ],
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            '@typescript-eslint/no-explicit-any': 'error',
            'no-console': 'error',
            'no-shadow': 'off',
            '@typescript-eslint/no-shadow': 'error',
            eqeqeq: ['error', 'always'],
        },
    },
    {
        files: ['**/*.spec.ts'],
        rules: {
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
        },
    },
);
