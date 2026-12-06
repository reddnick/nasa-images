import js from '@eslint/js';
import ngrx from '@ngrx/eslint-plugin';
import angular from 'angular-eslint';
import prettier from 'eslint-config-prettier';
import importX, { createNodeResolver } from 'eslint-plugin-import-x';
import unusedImports from 'eslint-plugin-unused-imports';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
    { ignores: ['dist/**', '.angular/**', 'coverage/**'] },
    {
        files: ['**/*.ts', '**/*.mts'],
        extends: [
            js.configs.recommended,
            tseslint.configs.recommendedTypeChecked,
            angular.configs.tsRecommended,
            prettier,
        ],
        processor: angular.processInlineTemplates,
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        plugins: { 'import-x': importX, 'unused-imports': unusedImports },
        settings: {
            // Without a resolver import-x cannot follow extension-less TypeScript imports and silently skips path rules.
            'import-x/resolver-next': [createNodeResolver({ extensions: ['.ts', '.mts', '.js', '.mjs'] })],
        },
        rules: {
            // Selectors and class names (ADR-0001: pages end in `Page`, the rest in `Component`).
            '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
            '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'app', style: 'camelCase' }],
            '@angular-eslint/component-class-suffix': ['error', { suffixes: ['Component', 'Page'] }],
            '@angular-eslint/directive-class-suffix': ['error', { suffixes: ['Directive'] }],

            // Modern Angular only: OnPush, signals, function APIs, inject().
            // OnPush is the default since v22: never opt out (`Eager`), never restate it.
            '@angular-eslint/prefer-on-push-component-change-detection': ['error', { allowExplicitOnPush: false }],
            '@angular-eslint/prefer-standalone': 'error',
            '@angular-eslint/prefer-signals': 'error',
            '@angular-eslint/prefer-inject': 'error',
            '@angular-eslint/prefer-output-readonly': 'error',
            '@angular-eslint/no-uncalled-signals': 'error',
            '@angular-eslint/no-implicit-take-until-destroyed': 'error',
            '@angular-eslint/use-lifecycle-interface': 'error',
            '@angular-eslint/no-global-document': 'error',

            'import-x/order': [
                'error',
                {
                    groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
                    'newlines-between': 'always',
                    alphabetize: { order: 'asc', caseInsensitive: true },
                },
            ],
            // Root CLAUDE.md → Architecture rules 1–2: dependencies point down (features → shared → core),
            // and a domain reaches another domain only through its index.ts. One zone per domain.
            'import-x/no-restricted-paths': [
                'error',
                {
                    basePath: './src/app',
                    zones: [
                        { target: './core', from: './features', message: 'core must not depend on a feature.' },
                        { target: './core', from: './shared', message: 'core must not depend on shared.' },
                        { target: './shared', from: './features', message: 'shared must not depend on a feature.' },
                        {
                            target: './features/search',
                            from: './features',
                            except: ['./search'],
                            message: 'Another domain is imported only through its index.ts.',
                        },
                        {
                            target: './features/account',
                            from: './features',
                            except: ['./account'],
                            message: 'The account domain imports no other domain.',
                        },
                        {
                            target: './features/annotations',
                            from: './features',
                            except: ['./annotations', './search/index.ts'],
                            message: 'Another domain is imported only through its index.ts.',
                        },
                        {
                            // Sync reads the two tier 1 stores and the session (sync plan «Dependencies»); no one imports sync's internals.
                            target: './features/sync',
                            from: './features',
                            except: ['./sync', './search/index.ts', './annotations/index.ts', './account/index.ts'],
                            message: 'Another domain is imported only through its index.ts.',
                        },
                        {
                            // Platform reads the busy gate and the sign-out of the other domains (PWA plan «Platform»).
                            target: './features/platform',
                            from: './features',
                            except: [
                                './platform',
                                './account/index.ts',
                                './search/index.ts',
                                './annotations/index.ts',
                                './sync/index.ts',
                            ],
                            message: 'Another domain is imported only through its index.ts.',
                        },
                    ],
                },
            ],
            'unused-imports/no-unused-imports': 'error',
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/explicit-function-return-type': [
                'error',
                { allowExpressions: true, allowTypedFunctionExpressions: true, allowHigherOrderFunctions: true },
            ],
            'no-shadow': 'off',
            '@typescript-eslint/no-shadow': 'error',
            eqeqeq: ['error', 'always'],
            'no-console': ['error', { allow: ['warn', 'error'] }],
            // PWA FR-029: the browser may clear stored data under pressure; the app never asks it not to
            // (fixture: scripts/eslint-rules.spec.mts). `persist` on anything named `storage` — the
            // history and annotations effects of that name stay allowed.
            'no-restricted-syntax': [
                'error',
                {
                    selector: "CallExpression[callee.property.name='persist'][callee.object.property.name='storage']",
                    message: 'FR-029: never ask the browser to persist storage',
                },
                {
                    selector: "CallExpression[callee.property.name='persist'][callee.object.name='storage']",
                    message: 'FR-029: never ask the browser to persist storage',
                },
            ],
        },
    },
    {
        // The shared schemas (packages/contracts) enter a domain through its own data/*.schemas.ts, which
        // re-exports them; core/config may read a limit. Everything else imports the domain's file.
        files: ['src/**/*.ts'],
        ignores: ['src/app/features/*/data/*.schemas.ts', 'src/app/core/config/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [
                        {
                            name: '@nasa-search/contracts',
                            message: "Import the shared schemas through the domain's data/*.schemas.ts.",
                        },
                    ],
                },
            ],
        },
    },
    {
        // NgRx rules (ADR-0002), scoped to TypeScript so the plugin's parser never touches templates.
        files: ['**/*.ts'],
        extends: [...ngrx.configs.allTypeChecked],
    },
    {
        // Build scripts' tests run on node:test, whose describe/it return promises the runner awaits itself.
        files: ['scripts/**/*.spec.mts', 'e2e/**/*.spec.mts'],
        rules: { '@typescript-eslint/no-floating-promises': 'off' },
    },
    {
        files: ['**/*.spec.ts'],
        rules: {
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/unbound-method': 'off',
        },
    },
    {
        files: ['**/*.html'],
        extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
        rules: {
            '@angular-eslint/template/prefer-control-flow': 'error',
            '@angular-eslint/template/prefer-self-closing-tags': 'error',
            '@angular-eslint/template/prefer-ngsrc': 'error',
            '@angular-eslint/template/button-has-type': 'error',
            '@angular-eslint/template/eqeqeq': 'error',
            '@angular-eslint/template/no-any': 'error',
            '@angular-eslint/template/no-inline-styles': 'error',
            '@angular-eslint/template/cyclomatic-complexity': ['warn', { maxComplexity: 10 }],
        },
    },
);
