---
id: ADR-0013
title: Build-time prerender with hydration
status: Accepted
date: 2026-12-05
deciders: ['@reddnick']
---

# ADR-0013: Build-Time Prerender With Hydration

## Context

After perf items 1–6, the first visit to the search page still has its
largest paint at 2.80 s on the audit's throttled mobile profile. The
target is 1.8 s (`platform/prerender` SC-001). The page cannot paint
until about 223 kB of app code arrive, at 2.4 s on that link. The
`platform/prerender` spec asks for two pages to arrive already built and
the same for every visitor: the search page and the privacy policy. The
app must then take them over:

- without a jump (FR-008);
- keeping text typed meanwhile (FR-010);
- leaving focus where the user put it (FR-011);
- with nothing personal in the delivered HTML (FR-005).

Its Out of Scope excludes building pages per request on a server. The app
is Angular 22.3, zoneless, with NgRx effects that start at app init
(ADR-0002). It had no server rendering, so neither `@angular/ssr` nor
`@angular/platform-server` was installed.

## Decision

The web app's build prerenders `/`, `/search` and `/privacy` with
Angular's application builder in `outputMode: "static"`, and the browser
hydrates them with Angular 22's defaults minus the HTTP transfer cache
(owner, 2026-12-05: Q1 "Angular prerender + hydration", Q2 "v22 defaults
without the transfer cache").

How it fits together:

- **Build.** `angular.json` gains `server: src/main.server.ts`. The server
  routes (`app.routes.server.ts`) mark the three addresses
  `RenderMode.Prerender` and everything else `RenderMode.Client`. The
  build writes `index.html`, `search/index.html` and `privacy/index.html`,
  plus `index.csr.html` for every other address. There is no server at run
  time.
- **Hydration.** The browser calls
  `provideClientHydration(withNoHttpTransferCache())`. Incremental
  hydration and its event replay stay on as v22 ships them, with no
  `hydrate` triggers.
- **Server-only providers.** `app.config.server.ts` keeps browser-only
  start-up work out of the render (owner: Q3 "Server providers"):
  - the account session check never answers, so the header stays
    "checking";
  - a core interceptor refuses every request;
  - an `ErrorHandler` turns any render error into a build failure.

  Feature code keeps its existing "no window" guards and gains no
  platform checks.

- **New dependencies.** `@angular/ssr` and `@angular/platform-server`
  (22.3.x, first-party). Nothing of them reaches the browser bundle.

## Consequences

- ✅ The page paints after one round trip (HTML with inline critical CSS)
  instead of after the app code, which is the only way SC-001 can be met
  on this profile.
- ✅ Hydration reuses the DOM the user already sees, so takeover can be
  free of layout shift and keep focus and typed text (FR-008–FR-011).
- ✅ Output stays static files: any static host can serve it, and the
  hashed scripts and their HTML come from one build (FR-018).
- ⚠️ Every component on a prebuilt page must render the same on the
  server and the client, or hydration fails (`NG05xx`). The search box
  must stop writing `[value]` on its first render. Start-up code must run
  without a window, storage or network, or be provided browser-only. Both
  are new rules for contributors (`apps/web/CLAUDE.md`).
- ⚠️ `ng serve` and the e2e suites now render through the server too, so a
  hydration bug fails tests that never touched prerender, and the dev
  loop is slightly slower.
- ⚠️ `/` no longer turns into `/search` in the address bar. Both addresses
  are the same prebuilt page (owner: Q4).
- 💸 Hosts must map each address to its own file and every other address
  to `index.csr.html`, and serve HTML `no-cache`. A host that does not
  falls back to a broken hydration or a stale page. The local
  `serve-dist.mts` is changed to do this; real deployment is still
  postponed.
- 💸 The Angular service worker planned for `platform/pwa` (ADR-0010)
  answers every navigation from one index file. Serving the prebuilt
  search page for `/privacy` would break hydration, and serving
  `index.csr.html` gives an offline start without a prebuilt page. This
  must be settled when the second of the two features ships. Turning the
  worker on also flips `index.preloadInitial` to `false` by default.
- 💸 The build runs the app in Node workers, which makes it slower and
  adds two packages whose versions must follow `@angular/core` and
  `@angular/build` in every upgrade.
- 💸 Hydration and its event replay add code to the initial bundle, so the
  600 / 700 kB budget has less room.

## Alternatives considered

- **Angular's app shell (`appShell: true`)** — rejected because the app
  destroys and redraws the shell at takeover, which loses typed text and
  flickers (FR-008, FR-010), and one shell cannot be both the search page
  and the full privacy policy (FR-002).
- **Our own post-build snapshot (e.g. Playwright saving the drawn DOM)** —
  rejected because the snapshot carries no hydration data, so takeover
  redraws the page as the app shell does, with a home-grown build step to
  maintain.
- **Server-side rendering per request** — rejected because the spec
  builds pages once per version only (Out of Scope). A run-time Node
  server would be a new deployable for pages that are the same for
  everyone.
- **Hydration without incremental hydration and event replay
  (`withNoIncrementalHydration()`)** — rejected because it leaves the
  framework default for no gain: FR-010 is met by the search box adopting
  the native field's value, not by replay.
- **`isPlatformBrowser` checks in each start-up effect** — rejected
  because the guard would spread across four domains and be easy to
  forget. Server-only providers keep the rule in one file and make a
  forgotten case fail the build.

## Referenced by

- [`docs/specs/platform/prerender/spec.md`](../specs/platform/prerender/spec.md)
- [`docs/specs/platform/prerender/plan.md`](../specs/platform/prerender/plan.md)
  «Decisions», «Build and server rendering», «Start-up code on the server»
