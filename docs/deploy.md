# Deploying

The public deploy runs on three free tiers (owner, 2026-12-06: "Netlify + Render", with
Turso — `handoff/decisions.md`), all deployed from GitHub `reddnick/nasa-images`:

```
browser ──► Netlify  https://nasa-image-search-web.netlify.app
             │  static web app (apps/web/dist/web/browser), routing, cache and security headers
             └─ /api/*  proxied, same origin ──► Render  https://nasa-images-api-131p.onrender.com
                                                  │  apps/api (NestJS), free web service
                                                  └─► Turso  libsql://nasa-images-<org>.turso.io
                                                        the database (libSQL, ADR-0014)
```

The browser only ever talks to the Netlify origin: `/api/*` is proxied to Render on the
same origin, so the session cookie (`__Host-session`, `HttpOnly`, `Secure`,
`SameSite=Strict`, host-only) works as it does locally, and no CORS request is made.

Files that define the deploy:

| File                                | What it does                                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `netlify.toml`                      | build command, publish folder, every redirect: the signed `/api/*` proxy to Render, the pages, the 404                                              |
| `scripts/deploy/netlify-build.mjs`  | last build step: writes `_headers` (cache, security, CSP), then checks the build against every rule and **fails the deploy** when one does not hold |
| `scripts/deploy/check-netlify.mjs`  | the same check as `pnpm check:deploy` (in `pnpm verify`)                                                                                            |
| `render.yaml`                       | Render Blueprint for the API: build, start, health check, environment                                                                               |
| `apps/api/src/config/env.schema.ts` | every API variable, validated at start-up; production refuses to start without the required ones                                                    |

**Marked _unverified_ below:** what could only be checked with the real accounts. Everything
else was run locally on 2026-12-06 (see [What was verified](#what-was-verified)).

## Order of the first deploy

0. **The edge secret** — make one random secret, shared by Netlify and Render (Netlify signs
   every request it forwards to the API with it; the API trusts the visitor's address only on
   signed requests):

   ```bash
   openssl rand -base64 48      # keep it in a password manager; it goes into both dashboards
   ```

1. **Turso** — create the database, get its URL and a token.
2. **Render** — create the API from `render.yaml`, give it the Turso URL and token and the edge
   secret; note its URL. If it is not `https://nasa-images-api-131p.onrender.com`, change the `to` of
   the `/api/*` rule in `netlify.toml` and push.
3. **Netlify** — create the site from the repository, give it the edge secret
   (`API_SIGNATURE_TOKEN`, scope including **Runtime**).
4. If the Netlify site is not `nasa-image-search-web.netlify.app` (or you add a custom domain), set
   `CORS_ORIGINS` on Render to the real address.

The free tiers' limits change; **check the current terms** of each service before relying on
the numbers below.

## 1. Turso (database)

1. Sign up at <https://turso.tech> (GitHub login works) and install the CLI:
   `brew install tursodatabase/tap/turso` (macOS) or
   `curl -sSfL https://get.tur.so/install.sh | bash` (Linux), then `turso auth login`.
2. Create the database in a location near the Render region (`render.yaml` uses
   `frankfurt`; every query is a network round trip, so this matters — a push of 100 changes
   is several hundred statements):

   ```bash
   turso db locations                     # pick the one closest to Frankfurt, e.g. aws-eu-central-1
   turso group create default --location <location>   # only if the account has no group yet
   turso db create nasa-images
   ```

   _Unverified:_ the exact location names and whether a group must be created first depend on
   the current Turso CLI — follow its prompts. The web dashboard can do the same.

3. Get the URL and a token (the token is a secret — it goes only into Render):

   ```bash
   turso db show nasa-images --url        # libsql://nasa-images-<org>.turso.io
   turso db tokens create nasa-images     # a long JWT
   ```

The tables are created by the API itself: it applies the migrations in `apps/api/drizzle/` at
every start-up (already applied ones are skipped). If the API refuses to start with "The
database has foreign keys off", the database does not enforce foreign keys, which account
deletion relies on (`ON DELETE CASCADE`); libSQL turns them on by default — _unverified_ on
Turso's servers until the first start.

## 2. Render (API)

1. Sign up at <https://render.com> with GitHub and allow it to read `reddnick/nasa-images`.
2. **New → Blueprint**, pick the repository; Render reads `render.yaml` and shows one web
   service, `nasa-images-api`, on the free plan.
3. It asks for the three secrets:
   - `DATABASE_URL` — the `libsql://…` URL from Turso;
   - `DATABASE_AUTH_TOKEN` — the token from Turso;
   - `EDGE_SIGNATURE_SECRET` — the edge secret (step 0; at least 32 characters).
4. **Apply.** The first build installs the API's dependencies, builds `packages/contracts`
   and the API, and starts `node apps/api/dist/main.js`. Render checks
   `/api/v1/health`, which answers only once the database answers.
5. Note the service URL on the service page, e.g. `https://nasa-images-api-131p.onrender.com`
   (Render adds a suffix when the name is taken — then put that host into the `/api/*` rule of
   `netlify.toml`). Check it:

   ```bash
   curl https://nasa-images-api-131p.onrender.com/api/v1/health   # {"data":{"status":"ok"}}
   ```

The other variables are in `render.yaml`: `NODE_ENV=production` (Swagger is not mounted,
the session cookie is `Secure` with the `__Host-` prefix), `CORS_ORIGINS`, `TRUST_PROXY=1`,
`CLIENT_IP_HEADER=x-nf-client-connection-ip`, `DATABASE_TIMEOUT_MS=15000` (a transaction or
the health check's query that takes longer gets `503 database.unavailable` and the database
client is replaced — under Netlify's 26 s proxy timeout). The limits (`API_REQUESTS_PER_MINUTE`,
`SYNC_PUSHES_PER_MINUTE`, `IMAGE_ASSETS_*`) keep their defaults; to change one, add it under
**Environment** (`apps/api/.env.example` lists them all).

_Unverified:_ Node is taken from `.nvmrc` and pnpm through Corepack
(`corepack enable pnpm` in the build command, version from `package.json` →
`packageManager`). If the build says `corepack: command not found` or cannot write its shims,
replace `corepack enable pnpm &&` in the build command with
`npm install --global pnpm@<version from packageManager> &&`.

**Free tier** (check current terms): the service sleeps after about 15 minutes without
requests; the next request wakes it, which takes about a minute. The filesystem is reset on
every deploy and wake-up — which is why the data lives in Turso.

## 3. Netlify (web app)

1. Sign up at <https://netlify.com> with GitHub.
2. **Add new site → Import an existing project → GitHub →** `reddnick/nasa-images`.
3. Site name: `nasa-image-search-web` (→ `https://nasa-image-search-web.netlify.app`; another name works too —
   then do step 4 of the order above).
4. Build settings: leave them as Netlify reads them from `netlify.toml` (base directory empty,
   build command and publish directory from the file).
5. **Environment variables** (Site configuration → Environment variables), before the first
   build:
   - `API_SIGNATURE_TOKEN` = the edge secret (step 0), with scopes that include **Runtime** —
     Netlify reads it when it forwards a request, not only while building
     ([Netlify docs: signed proxy redirects](https://docs.netlify.com/manage/routing/redirects/rewrites-proxies/#signed-proxy-redirects)).
6. **Deploy.** Netlify installs with pnpm (`PNPM_VERSION` in `netlify.toml`), runs
   `pnpm build:contracts && pnpm --filter web build` (the production build with its prerender,
   preload and service-worker steps; the footer's build id is the commit's short sha), then
   `scripts/deploy/netlify-build.mjs`, which writes `_headers` into the publish folder and checks
   the build against every rule — a missing `index.csr.html`, a page without its rule, a stray
   `_redirects` or an unsigned API proxy fails the deploy, and Netlify keeps the previous one.

The redirects are in `netlify.toml` (a signed proxy is only possible there, and a `_redirects`
file would run before it):

- `/api/*` → `https://nasa-images-api-131p.onrender.com/api/:splat` (proxy, 200, forced, signed
  with `API_SIGNATURE_TOKEN`: Netlify adds `X-Nf-Sign`);
- `/search`, `/search/`, `/privacy`, `/privacy/` → their prebuilt pages; `/account` and
  `/account/*` → `index.csr.html` (200); anything else → `index.csr.html` with **404** — the
  app shows its "Page not found", and a missing `.js`/`.css` is a 404 too, never the HTML
  with a 200.

The headers (`_headers`, generated):

- `Cache-Control: public, max-age=31536000, immutable` for each hashed file,
  `no-cache, max-age=31536000` for each HTML file (browsers still revalidate it every time; the
  `max-age` is read only by the service worker, which keeps each version's pages as installed —
  `platform/pwa` plan «Service worker»), `no-cache` for every other file (`ngsw.json`,
  `ngsw-worker.js`, `favicon.ico`) and page address; on every path HSTS (one year), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`,
  `Permissions-Policy` and the **Content-Security-Policy**.

Netlify compresses (brotli/gzip) and serves over HTTP/2 itself.

**The "Powered by Netlify" badge** (free plan, sites created from 2026-08-19; it can be turned
off only on a paid plan, Project configuration → General → Powered by Netlify badge). Netlify
appends a comment and `<script async src="/.netlify/scripts/hud?variant=public" …>` after
`</html>` to every HTML answer, at its edge. So the HTML the browser and the service worker get
is never the file the build wrote: `ngsw.json` therefore lists the pages without a hash
(`apps/web/scripts/ngsw-unhashed-pages.mts`) — with hashes, every worker install failed. The
badge itself does not render here: Netlify's page says a CSP whose `script-src` lacks
`'unsafe-inline'` (ours) keeps it from rendering, and nothing else is affected. Observed 2026-12-07, not
documented by Netlify: the snippet is added only when the request's `Accept` allows
`text/html` (or `*/*`); nothing here relies on that.

### The Content-Security-Policy

`script-src 'self'` plus the SHA-256 of each inline script the build put into the HTML (the
start-up script of `src/index.html`, Angular's event-replay script and its bootstrap call, the
stylesheet loader) — computed at build time, so it follows every build; no `'unsafe-inline'`
for scripts. `style-src` keeps `'unsafe-inline'` (Angular inserts component styles at run time
and Material sets inline styles; a static host has no nonce). `img-src` allows
`https://images-assets.nasa.gov`, `data:` and `blob:` (images saved for offline use);
`connect-src` allows the NASA search API and asset host (the service worker fetches thumbnails
for the page). Checked on 2026-12-06 in Chromium on the production build: no violation on `/`,
`/search` with a live NASA search and thumbnails, `/privacy`, `/account/sign-up` with a sign-up
through the proxy, the not-found page, and with the service worker in control.

## 4. CORS_ORIGINS

The browser never makes a cross-origin call to the API (the proxy keeps it on one origin), so
`CORS_ORIGINS` only says which other origins may call it with credentials — but production
requires it to be set, and it should name the site. `render.yaml` sets
`https://nasa-image-search-web.netlify.app`. For another site name or a custom domain, set
`CORS_ORIGINS` on Render (Environment) to the address the app is opened at — several,
comma-separated, if both are used — and let Render redeploy.

## Checking a deploy

```bash
SITE=https://nasa-image-search-web.netlify.app
curl -s $SITE/api/v1/health                                  # {"data":{"status":"ok"}} — through the proxy
curl -sI $SITE/ | grep -iE 'content-security|cache-control'  # the CSP; cache-control: no-cache
curl -sI $SITE/main-XXXXXXXX.js | head -1                    # HTTP/2 404 — a missing file
curl -sI $SITE/account/sign-in | head -1                     # HTTP/2 200
curl -sI $SITE/index.csr.html | grep -i cache-control         # no-cache, max-age=31536000
curl -s $SITE/ngsw.json | grep -c '\.html": "'               # 0 — no page in the hash table
```

In the browser: sign up, reload — still signed in (the cookie survived the proxy); sign in on a
second browser and see the history and polygons sync; DevTools → Application → Service workers
shows `ngsw-worker.js` active; `$SITE/ngsw/state` says `Driver state: NORMAL ((nominal))`
(not `EXISTING_CLIENTS_ONLY`); go offline and reload — the app still opens. The footer names
the commit it was built from.

**The visitor's address.** The API's per-IP limits must see the visitor, not Netlify or Render.
Netlify puts the visitor's address in `x-nf-client-connection-ip` and signs the request
(`X-Nf-Sign`, HS256 with the edge secret). The API takes that address as the source only when
the signature verifies with `EDGE_SIGNATURE_SECRET`, comes from Netlify, has not expired and is
for the production deploy (`apps/api/src/common/http/client-ip.ts`, `edge-signature.ts`). A
direct call to the Render URL — or a deploy preview — cannot sign, so a header it sets is
ignored and `TRUST_PROXY=1` decides. Each fallback is logged on Render as a warning naming the
header and the reason (`no valid Netlify signature (missing)`, `(bad-signature)`, `(expired)`,
…), at most once per reason in ten minutes; the health check is not reported.

_Unverified_ until the first deploy — check it:

1. Render → Logs must **not** show "Per-IP limits fall back to TRUST_PROXY … bad-signature"
   while you use the site. If it does, the two secrets differ (or `API_SIGNATURE_TOKEN` lacks
   the Runtime scope): set them again and redeploy both.
2. Send more than `API_REQUESTS_PER_MINUTE` (120) requests in a minute from one machine, e.g.
   `for i in $(seq 125); do curl -s -o /dev/null -w '%{http_code} ' $SITE/api/v1/health; done`,
   see `429` at the end, and at the same time open the site from a phone on mobile data: it must
   still work.

## Updates

Push to `main` (or merge a PR into it):

- Netlify rebuilds and publishes the web app on every push.
- Render rebuilds the API when the push touches what its build reads (`buildFilter` in
  `render.yaml`: `apps/api`, `packages/contracts`, the lockfile, …). Migrations run at its next
  start.
- The service worker picks up the new web version and offers it to open tabs
  (`platform/pwa`).

The two deploys finish independently, a minute or two apart. The sync wire format carries its
data version (`sync/user-data` FR-026), so a web app and an API one version apart tell the user
instead of corrupting data.

## Rollback

- **Web:** Netlify → Deploys → an earlier deploy → **Publish deploy**. Better: revert the
  commit and push — a device's service worker keeps the withdrawn version as its newest until
  it downloads a newer one (`HANDOFF.md` → Known issues, "a rollback to a version the device
  still holds").
- **API:** Render → the service → Events → an earlier deploy → **Rollback**. Migrations only
  move forward: an API older than the database's schema may not run. Roll the code back only to
  a deploy with the same migrations, or restore the database too (below).

## Backups (Turso)

- Turso keeps point-in-time history (the retention depends on the plan — check current terms).
  Restore into a new database, then point `DATABASE_URL` at it:
  `turso db create nasa-images-restored --from-db nasa-images --timestamp 2026-12-06T10:00:00Z`.
- Your own copy, e.g. weekly from any machine with the CLI:

  ```bash
  turso db shell nasa-images .dump > nasa-images-$(date +%F).sql
  ```

  Restore: `turso db create nasa-images-2 && turso db shell nasa-images-2 < nasa-images-<date>.sql`,
  then switch `DATABASE_URL` and `DATABASE_AUTH_TOKEN` on Render. The dump holds email addresses
  and password hashes: keep it private.

_Unverified:_ the exact `turso` flags; `turso db --help` is authoritative.

## Logs

- **API:** Render → the service → **Logs** (live and searchable for a limited time on the free
  plan). Unexpected errors (5xx) are logged; request bodies, passwords and synced content
  are never logged.
- **Web:** Netlify → Deploys → a deploy → its build log; the site itself has no server logs.
- **Database:** the Turso dashboard shows usage (rows read and written, storage).

## Free-tier limits and known trade-offs

Check the current terms; as of this writing:

- **Render free web service:** sleeps after ~15 minutes idle and wakes in about a minute, a
  monthly allowance of instance hours (enough for one service running all month), no
  persistent disk. Through Netlify's proxy, the first request after a sleep can time out
  (Netlify waits 26 s for a proxied response); the app shows the account as
  unavailable and asks again on its own every 15 s while online (`auth/accounts` FR-025), so
  it shows the account once the API is awake. The scheduled workflow
  `.github/workflows/keep-api-awake.yml` calls `/api/v1/health` through the proxy every 10
  minutes, which keeps the API awake within the free hours (owner, 2026-12-07); GitHub may delay
  a scheduled run and pauses the schedule after 60 days without repository activity — re-enable
  it under Actions, or run it by hand (`workflow_dispatch`).
- **Netlify free:** a monthly allowance of bandwidth and build minutes; one build per push.
- **Turso free:** limits on storage and rows read/written per month — ample for a reference.
- Every API query is a round trip to Turso; a large sync push takes seconds. Keep Render and
  Turso in the same region.

## Custom domain (optional)

Netlify → Domain management → add the domain and follow its DNS steps (Netlify issues the
certificate). Then add `https://<domain>` to `CORS_ORIGINS` on Render. The HSTS header has no
`includeSubDomains`, so other hosts of the domain are unaffected.

## What was verified

Locally, on 2026-12-06 (macOS, arm64):

- The API on a libSQL `file:` database: the unit and e2e suites (the sync convergence suite
  included), with a stub client whose calls never settle for the deadline and client
  replacement, and signed, unsigned, forged and expired `X-Nf-Sign` values for the visitor's
  address; the built API in production mode answered health, sign-up (`Set-Cookie:
__Host-session=…; HttpOnly; Secure; SameSite=Strict`) and `/accounts/me`.
- `pnpm check:deploy` against the real production build: every address → file and status,
  404s, cache headers, security headers, the signed API proxy, and that the CSP lists every
  inline script; `netlify-build.mjs` fails on a build without `index.csr.html` or with a
  `_redirects` file.
- The production build served under the generated rules with the API behind the proxy, in
  Chromium: the pages above with no CSP violation, a sign-up and `/accounts/me` through the
  proxy, the service worker active.

Not verified (needs the accounts): Turso itself (`libsql://` URL, token, foreign keys on its
servers), Render's build environment (Corepack, `.nvmrc`), Netlify's handling of the
redirects and the generated `_headers` (the local model follows Netlify's documentation), the
signed proxy end to end (`X-Nf-Sign` and the visitor header reaching Render), and the cold-start
timeout. `netlify-cli` could not be downloaded in this
session, so `netlify build` was not run locally.
