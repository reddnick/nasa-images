# Report

A NASA image search app: type a phrase, get results as you type, open an
image and draw polygons on it. Optional accounts sync the search history and
the polygons across devices. The app works offline after the first visit.

- **Live:** https://nasa-image-search-web.netlify.app (web) ·
  https://nasa-images-api-131p.onrender.com (API, free tier, kept awake by a
  scheduled ping)
- **Code:** https://github.com/reddnick/nasa-images; CI green on `main`
- **Details:** [README](README.md) (architecture, running, folder layout) ·
  [specs](docs/specs/README.md) · [ADRs](docs/adr/README.md) ·
  [journal](HANDOFF.md)

## What was built

- **Typeahead search.** No submit button and a 300 ms pause before a search.
  A newer phrase cancels the older request. Results load in batches of 50 into
  a virtual list, up to NASA's 10 000-result cap. Every view has loading,
  error, empty and "too short" states.
- **Query history.** Only searches that returned results are kept, up to 100.
  Suggestions match word prefixes in any order ("ro ma" finds "mars rover").
- **Polygon editor.** Draw, drag, rotate and delete polygons with mouse,
  touch or keyboard. Coordinates are stored in image pixels, so polygons keep
  their place when the image resizes.
- **Images with polygons.** A panel next to the search field lists every
  annotated image and opens it in one activation, whether or not the image is
  in the current results.
- **Accounts.** Optional email and password. Sign-up, sign-in and sign-out,
  signing out other devices, changing the password and deleting the account
  are all supported. Sign-in attempts are limited, the API never reveals
  whether an account exists, and the app sends no email.
- **Sync.** History and polygons follow the user to their other devices.
  Changes made offline wait in an outbox. A conflict on one item is settled by
  the later change, and the server sets the change times.
- **Prerender.** `/`, `/search` and `/privacy` are built ahead of time and
  hydrated in the browser. Text typed before the app takes over is kept.
- **PWA.** A service worker serves the app shell. Results, thumbnails and
  opened images are saved in IndexedDB through a same-origin image proxy, and
  a "New version available" bar appears when the app is updated.

## What was used

- **Web:** Angular 22 (standalone components, zoneless, signals, OnPush),
  NgRx (store, entity, functional effects), Angular Material and Tailwind,
  the CDK virtual scroll, the Angular service worker, `@angular/ssr` for the
  build-time prerender, and Vitest.
- **API:** NestJS 12 (ESM), Zod through Standard Schema, Drizzle on libSQL
  (Turso in production, SQLite locally), an opaque session cookie, scrypt for
  passwords, and Swagger on `/docs`.
- **Shared:** the `@nasa-search/contracts` package holds the zod/mini schemas
  that both the web app and the API validate against.
- **Tooling:** pnpm workspaces, TypeScript strict with
  `noUncheckedIndexedAccess`, ESLint flat config, Prettier, Conventional
  Commits through git hooks, and Playwright with axe accessibility checks.
- **Hosting:** the web app is on Netlify, which proxies `/api/*` to the API
  over signed requests. The API runs on Render, and the database is a Turso
  libSQL database near Frankfurt. Everything is on free tiers.

## How the work was done

- **Spec-driven.** Each feature went spec → plan → tasks → test-first code.
  The specs say what and why; the plans say how. Every functional requirement
  has a test that names it (`it('FR-012: …')`).
- **Decisions on record.** The owner's choices are dated in
  `handoff/decisions.md`. The 15 ADRs record the non-routine choices: NgRx,
  Material after PrimeNG's licence change, the session cookie, per-item sync,
  the service worker, prerendering, libSQL and others.
- **Review and QA.** Each feature then had a `/review` by separate agents
  (TypeScript, silent failures, security). A black-box QA agent then tested
  the running app against the spec and saw only the spec. Every QA bug became
  a failing test first, then a fix, then a re-test, repeated until the re-test
  was clean.
- **Status.** Seven specs are Implemented. The PWA spec waits on one task:
  the manual browser matrix (T698).

## How the metrics were measured

- **Tools.** Performance was measured with Playwright through the Chrome
  DevTools Protocol, on the production build served locally.
- **Phone profile.** Pixel 7 viewport, CPU slowed 4×, and slow 4G
  (1.47 Mbit/s down), as Lighthouse uses for mobile.
- **Medians.** Every reported number is the median of 5 runs.
- **Paint and layout.** The largest paint and layout shifts were read with
  `PerformanceObserver` in the page.
- **Smoothness.** Scrolling and polygon dragging were measured from
  `requestAnimationFrame` intervals: no dropped frames, plus the main-thread
  work per frame.
- **Request counts.** Requests were counted at the network layer, for
  example one request for a 10-character burst of typing.
- **Lighthouse.** The owner ran Lighthouse 13.7.0 (mobile) separately.
- **Scripts.** The measurements are scripts in `apps/web/e2e/perf/`:
  `pnpm --filter web perf`, `perf:first-page`, `perf:takeover`,
  `perf:annotated-images` and `test:e2e:pwa`.

## Results

| Measure                                                  | Result                                            |
| -------------------------------------------------------- | ------------------------------------------------- |
| Largest paint of `/`, phone profile                      | 0.74 s prerendered (2.84 s client-only)           |
| Lighthouse mobile: prerendered page / PWA first visit    | 100 / 100 (LCP 0.8 s, CLS 0, TBT 60 ms)           |
| Layout shift until usable and at hydration               | 0                                                 |
| First results after typing stops (150 ms API)            | about 840 ms                                      |
| Scrolling 2 000 rows; dragging 20 polygons × 50 vertices | no dropped frame; p95 17–18 ms (60 Hz)            |
| Repeat visit, field accepts typing                       | 0.34 s, no app file from the network              |
| Offline start with history suggested                     | 0.33 s; 20/20 starts in Chromium, Firefox, WebKit |
| Images with polygons: first items shown                  | 12–17 ms; 500 items scroll with no dropped frame  |

The first-page work took the largest paint from 4.96 s to 2.80 s before
prerendering, and prerendering took it to 0.74 s.

## Quality

- **Tests** in the last CI run, all passed:

  | Suite                                     | Tests |
  | ----------------------------------------- | ----- |
  | Web unit                                  | 1677  |
  | API unit                                  | 354   |
  | Contracts                                 | 50    |
  | Web e2e (desktop and Pixel 7)             | 292   |
  | Live journeys against the real API        | 2     |
  | Prebuilt pages (incl. Firefox and WebKit) | 111   |

  API e2e: 142, from the last local `pnpm verify`. The service-worker suite
  (`test:e2e:pwa`, 38 tests) runs outside `verify`.

- **One gate.** `pnpm verify` runs format, lint, typecheck, unit, e2e, live,
  build, prebuilt pages and the deploy check, and CI runs the same command.
- **Repo rules.** All text is English, and `pnpm lint` fails on any Cyrillic
  character in tracked files.

## Known limits

- **Cold start.** The free Render instance sleeps after ~15 minutes idle and
  takes about a minute to wake. A scheduled GitHub Actions workflow pings
  `/api/v1/health` every 10 minutes to keep it awake. If a ping is missed,
  the app keeps asking for the account every 15 s until the API answers
  (`auth/accounts` FR-025). Search keeps working either way, because it calls
  NASA directly.
- **Styles CSP.** The content security policy still allows inline styles
  (`style-src 'unsafe-inline'`).
- **Not yet checked by hand.** The PWA browser matrix on real Edge, Safari
  and phones (T698) and two-window sync on production (FR-020) are still
  open.
- **Full list:** `HANDOFF.md` → Known issues.
