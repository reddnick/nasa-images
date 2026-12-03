# Handoff

Last updated: 2026-12-03

The work journal. `docs/` says what the product must do; this file says what
was built, **why** it was built that way, and what is still wrong. Update it
as things happen — a decision when it is made, a deviation when it is taken.
Write what was decided and why, what broke and how it was found — not a
changelog; git already has one. When a section passes ~300 lines, move it to
`handoff/<section>.md` and leave a link here.

## Now

- Branch: `main` (git initialised 2026-12-03, nothing committed yet) — tier 1 specs all Approved, all three plans Draft; ADR-0002, ADR-0003 and ADR-0004 Proposed; `apps/web/CLAUDE.md` rewritten for NgRx and PrimeNG + Tailwind; no code written
- Tasks: `search/typeahead-results` Open (T001–T073); the other two features get their tasks after this one lands
- Next step: owner installs Node 24 and pnpm ≥ 10, then `/implement docs/specs/search/typeahead-results/tasks.md`

## Decisions

Owner's and reviewer's decisions, dated, in their own words, and where each
is reflected.

| Date       | Decision                         | Why                 | Reflected in            |
| ---------- | -------------------------------- | ------------------- | ----------------------- |
| 2026-12-03 | Owner: "with focus on performance and anything else you find important … make use of entity provider and we can get into anything that you will be cool things. for example service workers capacitor etc" | Owner's emphasis on top of the tier 1 assignment: performance is the primary quality, `@ngrx/entity` is mandatory, PWA/Capacitor are welcome extras | tier 1 specs (`search/*`, `annotations/polygon-editor`) |
| 2026-12-03 | Owner: "we talk in the chat in Ukrainian, all documents in English. Analysis first, choosing tools and libraries; we build nothing without a command" | Process rule: chat in Ukrainian, every file in English; analysis first, no implementation until the owner says go | this journal |
| 2026-12-03 | Owner: "I need to build the project as a reference, so that I can later give this test assignment at interviews; I need to build it myself and understand every detail" | Purpose: a reference solution for interviews. Every non-obvious choice must be explained (ADRs, README), the candidate-level scope must stay separable from the extras | ADRs |
| 2026-12-03 | Public API: NASA Image and Video Library (`images-api.nasa.gov`) — owner: "yes" | No key, CORS `*`, `total_hits` + `page`/`page_size`, image variants with dimensions. AIC sits behind a Cloudflare challenge, Openverse has a 1 000/day anonymous cap, Unsplash/Pexels need a key | spec `search/*`, ADR to come |
| 2026-12-03 | "NgRX entity provider" = `@ngrx/entity` (`createEntityAdapter`) — owner: "yes" | Fits "actions, effects, reducers, selectors"; `@ngrx/data` generates REST CRUD, which does not match local-only queries and polygons | spec `search/query-history`, `annotations/*` |
| 2026-12-03 | Backend — owner: "it would be good to integrate a backend if it fits, maybe add users, authorisation, caching together with the front end" | `apps/api` stays. Scope and ordering of the backend are a separate analysis (see Decisions below once taken) | `HANDOFF.md` → Now |
| 2026-12-03 | Capacitor — "postponing for now"; public deploy — "may be useful, but not now"; git init / GitHub — "postponing" | Keep focus on the reference implementation first | `HANDOFF.md` → Known issues |
| 2026-12-03 | Backend shape, owner: "yes" to option A — the web app calls NASA directly; `apps/api` only holds accounts, sessions and per-user sync of query history and polygons | Candidates have no backend, so the web app must be complete on its own; the backend is an add-on switched on by a session | ADR to come, specs `auth/accounts`, `sync/user-data` |
| 2026-12-03 | Storage for `apps/api`, owner: "yes" — SQLite file via Drizzle ORM (`better-sqlite3`), not Postgres in Docker | Zero infrastructure to run the reference; driver swap to Postgres is a config change | ADR to come |
| 2026-12-03 | Order of work, owner: "yes" — tier 1 (the core assignment: typeahead search, query history, polygon editor; no backend) first, then tier 2 (backend), then extras (PWA, URL sync, image proxy, deploy, Capacitor) | Keeps the candidate-level scope separable in history | `HANDOFF.md` → Now |
| 2026-12-03 | "a day" = the time budget candidates get for the task, owner: "yes" | Reference scope of tier 1 should be achievable in one day by a strong candidate; tiers 2–3 are explicitly beyond | this journal |
| 2026-12-03 | `search/typeahead-results` limits, owner: "all defaults OK" — pause 300 ms, minimum phrase 2 characters, maximum phrase 100 characters, batch 50, prefetch 10 rows before the end, cache 5 minutes / 50 phrases, retries 2 (500 ms, then 1 500 ms), row = thumbnail + title + date + centre | The assignment names no numbers; these are the proposed defaults, accepted as-is | `docs/specs/search/typeahead-results/spec.md` → Approved |
| 2026-12-03 | `search/query-history` limits, owner: "all defaults OK" — prefix replacement window 10 s for single-use entries, history 100 phrases, an opened image counts as one extra use, 8 suggestions, only phrases matching every typed word, recent phrases suggested on an empty field, history persists locally across reloads | Proposed defaults, accepted as-is | `docs/specs/search/query-history/spec.md` → Approved |
| 2026-12-03 | Owner: "1. delete it, 2. OK 3. well, that was just an example of the starter kit, edit what is needed" — the `git init` step is removed from `scripts/bootstrap.sh`; ADR-0003 (NASA API) is written; `apps/web/CLAUDE.md` is rewritten for NgRx | The starter kit's conventions are a starting point, not a constraint; git stays postponed and the script must not create a repository behind the owner's back | `scripts/bootstrap.sh`, ADR-0003, `apps/web/CLAUDE.md` → Structure / Layers / Naming / Angular rules / Tests |
| 2026-12-03 | Owner: "1. we drop git 2. OK 3. I'll install Node 24 myself" — git is no longer postponed (`git init -b main` done the same day, no commits yet); package name `nasa-image-search`; the owner installs Node 24 locally | Commits are the evidence for every ticked task; the bootstrap script stays git-free (decision above) and git is initialised by hand | `.git/`, `docs/specs/search/typeahead-results/tasks.md` → Open |
| 2026-12-03 | UI kit, owner: "I like PrimeNG more visually. I like Tailwind … yes, do the ADR and the plan edits, the Aura preset" | PrimeNG 22 + Tailwind 4 (`tailwindcss-primeui`) replace Angular Material in every plan; Aura preset, dark mode follows the system; CDK stays for virtual scroll and a11y helpers | ADR-0004, plans of all three tier 1 features, `apps/web/CLAUDE.md` → Styles |
| 2026-12-03 | `annotations/polygon-editor` limits, owner: "all defaults OK" — draft discarded on close, close tolerance 8 screen px, minimum vertex distance 4 screen px, palette of 6 colours, 20 polygons per image / 50 vertices per polygon, polygons persist locally across reloads, moves keep every vertex inside the image, self-intersecting polygons allowed | Proposed defaults, accepted as-is | `docs/specs/annotations/polygon-editor/spec.md` → Approved |

## Deviations from the plan

Deliberate departures from a `plan.md`, with the reason.

- YYYY-MM-DD · `<plan path>` § <section> — <what changed and why>

## Known issues & debts

What is knowingly not done or not right, and what it would take.

- Git initialised but empty (2026-12-03) — impact: `simple-git-hooks` / commitlint are inactive until the first `pnpm install` after bootstrap — fix: T001 makes the first commit; hooks install with `prepare`
- No public deploy (owner: "not now", 2026-12-03) — impact: demo runs locally only — fix: Cloudflare Pages / Netlify for `apps/web`, a Node host for `apps/api`
- Capacitor postponed (owner: "postponing for now", 2026-12-03) — impact: none for the browser reference — fix: separate feature later, needs Xcode / Android Studio
- `scripts/bootstrap.sh` no longer runs `git init`; its closing message still says "First commit: git add -A && git commit …" — impact: none until git is initialised — fix: wording, when git is lifted

## Environment traps

Something that cost time and will cost it again.

- Local `node -v` is 20.10.0 while `.nvmrc` says 24 and `engines` says ≥22.22 — Angular 22 will refuse to install/build — run `nvm install 24 && nvm use` before scaffolding
- NASA image assets (`images-assets.nasa.gov`) send no `Access-Control-Allow-Origin` — drawing them into a canvas taints it — render the photo as `<img>` and keep the canvas as a transparent overlay for polygons only
- NASA search API refuses to page past 10 000 results (`page × page_size > 10000` → `{"reason":"Maximum number of search results have been displayed…"}`) — cap batch pagination at `min(total_hits, 10000)`
- NASA asset `href`s may contain spaces (6 of 100 sampled) — pass them through `encodeURI` before use
- `~medium` variant exists for only 14 of 100 sampled items (`~small` 75, `~large` 10, `~thumb` and `~orig` 100) — pick the dialog image by preference order, do not hard-code a variant

## Done

- YYYY-MM-DD — <feature> — <PR / commit range> — <one line worth knowing>
