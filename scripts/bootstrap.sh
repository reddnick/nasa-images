#!/usr/bin/env bash
# Turns this starter kit into a working repo: scaffolds apps/web (Angular)
# and, unless --no-api, apps/api (NestJS) with their official CLIs, lays the
# kit's files (CLAUDE.md, eslint.config.mjs) back over the scaffold, aligns
# the scaffold with the kit's conventions, and installs the lint / format /
# commit toolchain.
#
# Usage: bash scripts/bootstrap.sh [--no-api] [--name <package-name>]
#
# Safe to re-run: an app that is already scaffolded is left alone.

set -euo pipefail
cd "$(dirname "$0")/.."

WITH_API=1
NAME=""
while [ $# -gt 0 ]; do
    case "$1" in
        --no-api) WITH_API=0 ;;
        --name) NAME="$2"; shift ;;
        *) echo "unknown argument: $1" >&2; exit 1 ;;
    esac
    shift
done

step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }

command -v pnpm >/dev/null || { echo "pnpm is required (corepack enable)" >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=22)?0:1)' \
    || { echo "Node >= 22.22 is required (see .nvmrc), found $(node -v)" >&2; exit 1; }

# Edit a JSON file in place with a JS function body over `j`.
json_edit() {
    node -e '
        const fs = require("fs");
        const [file, body] = process.argv.slice(1);
        const j = JSON.parse(fs.readFileSync(file, "utf8"));
        new Function("j", body)(j);
        fs.writeFileSync(file, JSON.stringify(j, null, 2) + "\n");
    ' "$1" "$2"
}

# tsconfig files carry comments, so no JSON.parse: insert after "compilerOptions": {
tsconfig_strict() {
    node -e '
        const fs = require("fs");
        const file = process.argv[1];
        let text = fs.readFileSync(file, "utf8");
        if (!text.includes("noUncheckedIndexedAccess")) {
            text = text.replace(/"compilerOptions"\s*:\s*\{/, m => `${m}\n    "noUncheckedIndexedAccess": true,`);
            fs.writeFileSync(file, text);
        }
    ' "$1"
}

# Move the kit's files out of the way, scaffold, put them back on top.
with_kit_files() {
    local dir="$1"; shift
    local stash
    stash="$(mktemp -d)"
    if [ -d "$dir" ]; then cp -R "$dir/." "$stash/"; rm -rf "$dir"; fi
    "$@"
    cp -R "$stash/." "$dir/"
    rm -rf "$stash"
}

json_edit package.json "j.packageManager = 'pnpm@$(pnpm -v)';"
if [ -n "$NAME" ]; then
    json_edit package.json "j.name = $(node -p 'JSON.stringify(process.argv[1])' "$NAME");"
fi

# ── web ───────────────────────────────────────────────────────────────────
if [ -f apps/web/angular.json ]; then
    step "apps/web already scaffolded — skipping"
else
    step "Scaffolding apps/web (Angular)"
    with_kit_files apps/web pnpm dlx @angular/cli@latest new web \
        --directory apps/web --skip-git --skip-install --package-manager pnpm \
        --style scss --ssr=false --routing --prefix app --ai-config=none --interactive=false

    # One workspace, one formatter config: the root ones rule.
    if [ -f apps/web/pnpm-workspace.yaml ]; then
        # Keep Angular's build-script decisions (pnpm >= 10 refuses unlisted ones).
        sed -n '/^allowBuilds:/,$p' apps/web/pnpm-workspace.yaml | sed '1d' >> pnpm-workspace.yaml
        rm apps/web/pnpm-workspace.yaml
    fi
    rm -f apps/web/.prettierrc apps/web/.editorconfig

    # ADR-0001: the root component and every generated file keep their type suffix.
    if [ -f apps/web/src/app/app.ts ]; then
        node -e '
            const fs = require("fs");
            const dir = "apps/web/src/app";
            for (const ext of ["ts", "html", "scss", "spec.ts"]) {
                fs.renameSync(`${dir}/app.${ext}`, `${dir}/app.component.${ext}`);
            }
            const edit = (file, ...pairs) => {
                let text = fs.readFileSync(file, "utf8");
                for (const [from, to] of pairs) text = text.replace(from, to);
                fs.writeFileSync(file, text);
            };
            edit(`${dir}/app.component.ts`,
                ["./app.html", "./app.component.html"],
                ["./app.scss", "./app.component.scss"],
                [/export class App\b/, "export class AppComponent"]);
            edit(`${dir}/app.component.spec.ts`, ["from \x27./app\x27", "from \x27./app.component\x27"], [/\bApp\b/g, "AppComponent"]);
            edit("apps/web/src/main.ts", ["from \x27./app/app\x27", "from \x27./app/app.component\x27"], [/\bApp\b/g, "AppComponent"]);
        '
    fi
    json_edit apps/web/angular.json '
        const project = j.projects.web;
        const component = project.schematics?.["@schematics/angular:component"] ?? {};
        project.schematics = {
            ...project.schematics,
            "@schematics/angular:component": { ...component, type: "component", style: "scss" },
            "@schematics/angular:directive": { type: "directive" },
            "@schematics/angular:service": { type: "service" },
            "@schematics/angular:guard": { typeSeparator: "." },
            "@schematics/angular:interceptor": { typeSeparator: "." },
            "@schematics/angular:pipe": { typeSeparator: "." },
            "@schematics/angular:resolver": { typeSeparator: "." },
        };
    '
    json_edit apps/web/package.json '
        delete j.packageManager;
        Object.assign(j.scripts, {
            dev: "ng serve",
            lint: "eslint .",
            "lint:fix": "eslint . --fix",
            typecheck: "tsc -p tsconfig.app.json --noEmit && tsc -p tsconfig.spec.json --noEmit",
            test: "ng test --watch=false",
        });
    '
    tsconfig_strict apps/web/tsconfig.json
fi

# ── api ───────────────────────────────────────────────────────────────────
if [ "$WITH_API" = 0 ]; then
    step "Skipping apps/api (--no-api)"
    rm -rf apps/api
elif [ -f apps/api/nest-cli.json ]; then
    step "apps/api already scaffolded — skipping"
else
    step "Scaffolding apps/api (NestJS)"
    with_kit_files apps/api pnpm dlx @nestjs/cli@latest new api \
        --directory apps/api --skip-git --skip-install --package-manager pnpm --strict --language TS

    # One linter (ESLint) and one formatter config across the repo.
    rm -f apps/api/.prettierrc apps/api/.oxlintrc.json
    json_edit apps/api/package.json '
        delete j.packageManager;
        delete j.scripts.format;
        for (const dep of ["oxlint", "oxlint-tsgolint"]) delete j.devDependencies[dep];
        Object.assign(j.scripts, {
            dev: "nest start --watch",
            lint: "eslint src test",
            "lint:fix": "eslint src test --fix",
            typecheck: "tsc --noEmit -p tsconfig.json",
        });
    '

    # The Nest CLI wires @nestjs/observe (a hosted telemetry service that needs
    # an account and keys) into every new app. A test assignment should not
    # ship a third-party SaaS nobody asked for: start from a plain module.
    if grep -q '@nestjs/observe' apps/api/src/app.module.ts 2>/dev/null; then
        json_edit apps/api/package.json 'delete j.dependencies["@nestjs/observe"];'
        cat > apps/api/src/app.module.ts <<'TS'
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

@Module({
    imports: [ConfigModule.forRoot({ isGlobal: true })],
    controllers: [AppController],
    providers: [AppService],
})
export class AppModule {}
TS
        cat > apps/api/src/main.ts <<'TS'
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
    const app = await NestFactory.create(AppModule);
    app.enableShutdownHooks();
    const port = app.get(ConfigService).get<number>('PORT', 3000);
    await app.listen(port);
}

await bootstrap();
TS
    fi
    tsconfig_strict apps/api/tsconfig.json
fi

# ── dependencies ──────────────────────────────────────────────────────────
step "Installing workspace dependencies"
pnpm install

step "Installing the lint / format / commit toolchain"
pnpm add -Dw eslint @eslint/js typescript-eslint globals eslint-config-prettier \
    eslint-plugin-import-x eslint-plugin-unused-imports prettier \
    lint-staged simple-git-hooks @commitlint/cli @commitlint/config-conventional
pnpm --filter web add -D angular-eslint
if [ -d apps/api ]; then
    pnpm --filter api add zod @nestjs/swagger @nestjs/config
fi

pnpm exec simple-git-hooks >/dev/null || true

step "Aligning the scaffold with the repo's ESLint and Prettier"
pnpm -r --if-present run lint:fix >/dev/null || true
pnpm format >/dev/null

step "Checking lint (fix what it reports before the first commit)"
pnpm lint 2>&1 | tail -25 || true

cat <<'EOF'

Done. Next:
  1. Fill the header of CLAUDE.md and record the owner's first request in handoff/decisions.md.
  2. Open Claude Code in this folder and run:  /new-spec <domain>/<feature>
  3. First commit:  git add -A && git commit -m "chore: bootstrap from starter kit"
EOF
