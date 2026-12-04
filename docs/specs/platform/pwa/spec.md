---
title: PWA
domain: platform
status: Draft
owner: '@reddnick'
created: 2026-12-04
updated: 2026-12-04
plan: ./plan.md
related-adrs: []
supersedes: null
---

# Feature Specification: PWA

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).
>
> **Angle:** performance and reliability. The app is already fast on a
> first visit (`search/typeahead-results` SC-007); this feature makes the
> second visit faster still, makes the app start and stay useful without a
> network, and makes it installable — without changing any behaviour of
> the features it wraps.

## User Scenarios & Testing _(mandatory)_

The user is the same person as in the tier 1 and tier 2 specs: someone who
searches the NASA image library, keeps a history of phrases and outlines
regions on images. Today every visit downloads the app again, and with no
network the app does not open at all — even though their history and
polygons are already stored on the device.

What the app holds on a device after this feature, in domain terms:

- **the app itself** — everything needed to start it and show every
  screen, including screens not yet opened;
- **the user's own data** — query history and polygons (already kept on
  the device by `search/query-history` and `annotations/polygon-editor`),
  and, when signed in, the changes waiting to be sent (`sync/user-data`);
- **saved public content** — search results and images the user has
  already seen, kept so they can be seen again offline.

### User Story 1 — A repeat visit opens at once (Priority: P1)

The user opened the app yesterday. Today they open it again on a slow
mobile connection, and the search page is usable straight away — the app
does not wait for the network to show itself. Only the search itself goes
to the network.

**Why this priority:** performance is the owner's first quality
(2026-12-03); a repeat visit that downloads nothing for the app is the
largest gain this feature can offer, and every other story depends on the
app being available from the device.

**Independent Test:** open the app once and let it finish; close it;
throttle the connection to a slow mobile profile and open it again;
measure the time until the search field accepts typing and count the
requests made for the app itself.

**Acceptance Scenarios:**

1. **Given** the user completed one visit of the current version, **When**
   they open the app again on a slow connection, **Then** the search page
   is usable within the limit of SC-001 and no part of the app itself is
   downloaded again.
2. **Given** the user has never opened any screen but the search page,
   **When** they later open a result's viewer or an account form, **Then**
   that screen appears without downloading any part of the app (FR-002).
3. **Given** it is the user's very first visit, **When** the page loads,
   **Then** it is as fast as without this feature (SC-002): preparing the
   app for later visits happens only after the search page is usable.

---

### User Story 2 — The app opens and works offline (Priority: P1)

The user is on a plane. They open the app — from the browser or the
installed icon — and it starts. Their past phrases are suggested, phrases
searched before still show the results they showed then, images opened
before still open, and they can draw, move and rotate polygons on them.
A new phrase cannot be searched, and the app says so plainly instead of
showing a generic error.

**Why this priority:** history and polygons are already on the device;
an app that refuses to open without a network hides the user's own data
from them. This is the reliability half of the feature.

**Independent Test:** search "moon" and open two of its images; draw a
polygon on one; go offline; reload; type "mo" and pick "moon"; see the
saved results; open both images; draw and move a polygon; type "jupiter"
and see the offline message.

**Acceptance Scenarios:**

1. **Given** the user completed one visit, **When** they open the app with
   no network, **Then** the search page appears within the limit of
   SC-003, with the offline state shown (FR-019) and the history
   suggested as usual (`search/query-history` User Story 2).
2. **Given** results of "moon" were saved for offline use (FR-007),
   **When** the user searches "moon" offline, **Then** those results are
   shown with the time they were saved, and scrolling stops at the last
   saved row with a message instead of requesting the next batch.
3. **Given** the user is offline, **When** they search a phrase with no
   saved results, **Then** the list shows an offline state naming the
   phrase — not the error state, no retries are made (FR-009), and the
   phrase is not remembered in the history.
4. **Given** an image was opened in the viewer before and saved (FR-011),
   **When** the user opens it offline, **Then** the image appears with its
   polygons and every action of `annotations/polygon-editor` works.
5. **Given** an image was never opened, or was dropped from storage,
   **When** the user opens it offline, **Then** the viewer says the image
   is not available offline, offers "Try again", and its polygons are kept
   (`annotations/polygon-editor` User Story 1, scenario 3).
6. **Given** the user is offline with a search on screen, **When** the
   network returns, **Then** the offline state disappears within 1 s and
   the next search goes to the network as usual; nothing is reloaded.

---

### User Story 3 — A new version arrives without breaking work (Priority: P1)

A new version of the app is published while the user has it open, or
between two of their visits. The user learns that it is available, gets
it at a moment that does not interrupt them, and never runs half of the
old version and half of the new.

**Why this priority:** once the app starts from the device (User Story
1), a missing or careless update path either strands users on an old
version forever or reloads the page under their hands. It ships together
with User Story 1 or not at all.

**Independent Test:** open the app; publish a new version; observe how
the app announces it; accept it while no drawing is in progress; confirm
the new version runs in every open tab and that the history and polygons
are intact.

**Acceptance Scenarios:**

1. **Given** the app is open and a new version is published, **When** the
   app next checks for one (FR-013), **Then** a "New version — Reload"
   notice appears (FR-014), and clicking "Reload" applies the new version
   in every open tab (FR-016).
2. **Given** a polygon is being drawn, moved or rotated, or a sync change
   is waiting to be applied after an action (`sync/user-data` FR-010),
   **When** a new version becomes available, or the user clicks "Reload"
   in another tab, **Then** nothing is reloaded or replaced in that tab
   until that action ends (FR-015).
3. **Given** two tabs of the app are open, **When** the new version is
   applied in one of them, **Then** the other tab switches to the new
   version too, and no tab keeps running the old version alongside the
   new one against the same stored data (FR-016).
4. **Given** the new version is applied, **When** the app starts again,
   **Then** the history, the polygons and any waiting sync changes are all
   still there, and saved results and images of the old version are
   either still usable or removed — never shown broken (FR-017).
5. **Given** the device is offline, **When** the user opens the app,
   **Then** the version already on the device starts; no update is
   required to start.
6. **Given** the user dismissed the "New version — Reload" notice, **When**
   they next start the app (no tab of it open before), **Then** the new
   version runs without any notice, and the dismissed notice did not
   appear again for that version in the meantime (FR-014).

---

### User Story 4 — Install the app (Priority: P2)

The user who returns often installs the app. It gets its own icon and
window, opens straight on the search page, and behaves exactly as in the
browser — including offline.

**Why this priority:** a visible sign of the extra and a convenience for
repeat users, but User Stories 1 and 2 deliver the performance and
reliability without it.

**Independent Test:** in a browser that offers installation, install the
app; open it from its icon; see its name, icon and its own window; search,
open an image, draw; go offline and open it again from the icon.

**Acceptance Scenarios:**

1. **Given** a browser that offers installation, **When** the user visits
   the app, **Then** an "Install app" control is shown, using it opens the
   browser's own install prompt, and installing from the browser's menu
   works as well (FR-020).
2. **Given** a browser that does not offer installation, **When** the user
   visits the app, **Then** no "Install app" control is shown — except on
   iPhone and iPad, where the app offers a short "Add to Home Screen"
   how-to instead (FR-031).
3. **Given** the app is installed, **When** the user opens it from its
   icon, **Then** it opens in its own window on the search page, with its
   name and icon, following the system light or dark preference.
4. **Given** the app is installed, **When** it is opened with no network,
   **Then** it behaves as in User Story 2.
5. **Given** the app is already installed, **When** the user opens it in
   the browser, **Then** it does not offer to install it again.

---

### User Story 5 — Signed in and offline (Priority: P2)

The user is signed in (tier 2). They open the app offline: their account's
history and polygons are there, the app shows that changes will wait, and
nothing about the account is lost or leaked because the network is gone.

**Why this priority:** `sync/user-data` User Story 4 already promises
that offline work loses nothing; this story makes it hold when the app
itself starts offline. It matters only once tier 2 ships.

**Independent Test:** sign in; draw a polygon; go offline; restart the
browser; open the app; see the polygon and the "waiting" sync state; draw
another; go online; see both reach a second device.

**Acceptance Scenarios:**

1. **Given** the user was signed in when the app was last open, **When**
   it starts offline, **Then** it shows the account's history and polygons
   and the sync state "waiting — offline" (`sync/user-data` FR-020); it
   does not show the user as signed out.
2. **Given** the app is offline, **When** the user tries to sign in or
   sign up, **Then** they are told this needs a connection, and the app
   keeps working (`auth/accounts` User Story 2, scenario 4).
3. **Given** the app started offline with waiting changes, **When** the
   network returns, **Then** the changes are sent within the limit of
   `sync/user-data` FR-015 and, if the session expired meanwhile, the user
   is asked to sign in again with nothing lost (`sync/user-data` FR-017).
4. **Given** the user is offline and signed in, **When** they sign out,
   **Then** sign-out is allowed: after the existing warning about changes
   still waiting to be sent, the account's data and the saved results and
   images are removed from the device at once, the app shows the user as
   signed out, and the session is ended on the server at the next
   connection (FR-024, FR-025).
5. **Given** a response about the account (who is signed in, the synced
   data), **When** the app saves content for offline use, **Then** that
   response is never served from saved content to anyone, and never
   outlives the sign-out (FR-023).

---

### User Story 6 — Saved content stays bounded, user data comes first (Priority: P3)

The user searches and opens images for weeks. The space the app takes on
the device stays under a known limit, the oldest saved content gives way
to the newest, and the history and polygons are never the thing that is
dropped.

**Why this priority:** without limits an offline store grows until the
browser clears it — possibly together with the user's own data. Rarely
seen, but a silent loss of polygons is the worst failure this feature can
cause.

**Independent Test:** with a lowered limit for the test, search and open
images until saved content exceeds it; confirm the total stays under the
limit, the least recently used items went first, and every phrase and
polygon is still there.

**Acceptance Scenarios:**

1. **Given** saved content is at its limit (FR-026), **When** new results
   or a new image are saved, **Then** the least recently used saved
   content is removed first and the total stays within the limit.
2. **Given** the device is low on space and the browser refuses to save
   more, **When** a result or image cannot be saved, **Then** the app
   works on as if it had not been offered for offline use, without an
   error shown; history, polygons and waiting changes are not affected.
3. **Given** saved content must be dropped, **When** choosing what goes,
   **Then** images with polygons are kept longer than images without
   (FR-028).

---

### Edge Cases

- **Never visited, or the first visit did not finish** before going
  offline → the app cannot start offline; the browser's own offline page
  is shown. The app is offline-ready only after one complete visit
  (FR-003).
- **The connection is present but useless** (captive portal, a request
  that never ends) → the app itself still starts from the device within
  SC-001; searches follow the existing timeout and retry rules
  (`search/typeahead-results` FR-017) and then the error state.
- **Saved results are old** → shown with the time they were saved; when
  older than 7 days (FR-008) they are not shown at all — the phrase gets
  the offline state of FR-009.
- **Online, a phrase has saved results** → the app searches the network as
  today; saved results are never shown while online (FR-010).
- **Offline, the user scrolls past the saved first batch** → the list ends
  with "More results need a connection"; on reconnect, scrolling resumes
  loading batches.
- **A phrase leaves the 20 most recently used** (a newer phrase is used,
  the phrase is removed from the history, or the history is cleared) → its
  saved results are removed (FR-008).
- **An image is saved at one size, and the window now asks for another**
  → offline, the saved size is shown scaled to fit; polygons stay in place
  because they refer to the image's own pixels
  (`annotations/polygon-editor` FR-023).
- **Only a thumbnail of a result is saved, not its larger image** → offline,
  the viewer follows User Story 2, scenario 5; the thumbnail is not
  stretched into the viewer.
- **A new version is published while the device is offline** → the device
  keeps the version it has until it is online again and the update flow
  runs.
- **A new version reads stored history or polygons in a newer form** →
  data from the older version is upgraded, never dropped (as
  `sync/user-data` FR-026 already requires for synced data); a tab still on
  the old version does not overwrite data it cannot read (FR-016).
- **Two versions are published before the user accepts the first** → the
  user gets the latest one; never an intermediate version.
- **The update itself fails half-way** (connection lost while downloading
  the new version) → the old version keeps running and starts next time;
  the update is tried again at the next check.
- **The browser clears the app's storage** (low space, the user clears
  site data) → if the history and polygons survive, saved content is
  simply rebuilt; if everything is gone, the app starts like a first
  visit. Once the app is installed it asks the browser to protect the
  user's data from such clearing (FR-029); in a browser tab it does not.
- **Private or incognito browsing** → the app works online; offline
  readiness lasts only as long as the private session, as the browser
  decides.
- **The browser does not support starting offline or installation** → the
  app works exactly as before this feature, online; nothing breaks and
  nothing offers what cannot work.
- **A shared computer, signed out** → no saved results or images from the
  signed-in user's visits remain: sign-out removed them together with the
  account's data (FR-025).
- **Signed out offline, then signed in again before any connection** →
  sign-in needs a connection (FR-022); at that connection the old session
  is ended first (FR-024), and it is never used again.
- **On iPhone or iPad, already opened from the Home Screen** → the
  "Add to Home Screen" how-to is not offered (FR-031).
- **Signed in, offline, and the account was deleted on another device** →
  on reconnect, `sync/user-data` FR-024 applies; saved content follows
  FR-025.
- **The account service is unreachable but the image library is
  reachable** → search works; sign-in reports the service as unavailable
  (`sync/user-data` User Story 2); this feature changes nothing there.

## Requirements _(mandatory)_

### Functional Requirements

**The app on the device**

- **FR-001**: After one complete visit, the app MUST start from the
  device: opening it again MUST NOT wait for the network to show the
  search page, and MUST NOT download any part of the app while the
  version on the device is current.
- **FR-002**: Every screen of the app — search, viewer with the editor,
  account forms and the privacy policy — MUST be available from the device
  after one complete visit, including screens the user has not opened yet.
- **FR-003**: Preparing the app for later visits MUST start only after the
  search page of the first visit is usable, and MUST NOT delay the first
  search.
- **FR-004**: The data the app sends to the network on a repeat visit MUST
  be only what the features themselves need — searches, images not yet
  saved, sync — plus the check for a new version (FR-013).

**Offline content**

- **FR-005**: Offline, the history MUST be suggested, remembered phrases
  removed and the history cleared exactly as `search/query-history`
  specifies.
- **FR-006**: Offline, every action of `annotations/polygon-editor` MUST
  work on every image whose larger image is saved on the device, and
  polygons MUST be remembered as usual.
- **FR-007**: Results of searched phrases MUST be saved for offline use
  within the scope of FR-008, each with the time it was fetched.
- **FR-008**: Saved results MUST be kept only for the 20 phrases of the
  history used most recently, and for each only its first batch (50 rows)
  with its total number of matches, as fetched the last time the phrase
  was searched online. Saved results older than 7 days MUST NOT be shown
  and MUST be removed; the saved results of a phrase that leaves those 20
  (pushed out by newer phrases, removed from the history, or the history
  cleared) MUST be removed.
- **FR-009**: Offline, a search for a phrase with saved results MUST show
  them with the time they were saved; a search for a phrase without them
  MUST show an offline state that names the phrase, MUST NOT be retried,
  and MUST NOT be remembered in the history (it found nothing because it
  could not search, not because nothing matched).
- **FR-010**: Saved results MUST be used only while the device is
  offline. Online, a search MUST behave exactly as `search/typeahead-results`
  specifies, including its 5-minute in-memory rule, and MUST never show
  saved results — not first, not as a fallback.
- **FR-011**: The larger image of every result opened in the viewer, and
  the thumbnails of the rows of saved results, MUST be saved for offline
  use within the limits of FR-026; no other image MUST be saved. A
  thumbnail MUST be removed when no saved results include its row any
  more.
- **FR-012**: Offline, an image or thumbnail that is not saved MUST show
  the existing placeholder or viewer error, with wording that says it
  needs a connection; no request MUST be retried while the device reports
  itself offline.

**Updates**

- **FR-013**: The app MUST check for a new version when it is opened and
  then once an hour while it stays open, without slowing any screen; no
  check MUST be made while the device is offline.
- **FR-014**: When a new version is available, the app MUST show a
  dismissible "New version — Reload" notice. The new version MUST be
  applied only when the user clicks "Reload" (never on its own while the
  app is open), and, if an action of FR-015 is in progress, only once it
  ends. A dismissed notice MUST NOT appear again for the same version; that
  version MUST then be applied the next time the app is started, with no
  notice.
- **FR-015**: A new version MUST NOT be applied while a polygon is being
  drawn, moved or rotated, while a suggestion list is open, or while an
  account form is being submitted; it MUST wait until the action ends.
- **FR-016**: Once a new version is applied in one tab, every other open
  tab of the app MUST switch to it as well, each as soon as no action of
  FR-015 is in progress in it; no tab MUST keep running the old version
  against the same stored data. Until it switches, a tab MUST NOT
  overwrite stored data written by the new version.
- **FR-017**: Applying a new version MUST keep the history, the polygons
  and waiting sync changes; saved content the new version cannot use MUST
  be removed, never shown broken.
- **FR-018**: The user SHOULD be able to see which version of the app is
  running.

**State and installation**

- **FR-019**: The app MUST show when the device is offline, on every
  screen, within 1 s of the change, and MUST stop showing it within 1 s of
  the connection returning; signed in, this is the sync state of
  `sync/user-data` FR-020, not a second indicator.
- **FR-020**: Starting offline (FR-001, FR-002) MUST work in the current
  versions of all major browsers — Chrome, Edge, Firefox and Safari, on
  desktop and mobile. In those of them that offer installation, the app
  MUST show its own "Install app" control only while the browser allows
  installation; using it MUST open the browser's install prompt, and
  installing from the browser's own menu MUST work as well. The control
  MUST NOT be shown once the app is installed or when the browser does
  not offer installation. The installed app MUST be named "NASA Image
  Search" (short name "NASA Images" where space is short), have an icon
  and its own window, open on the search page, and follow the system
  light or dark preference.
- **FR-021**: The installed app MUST behave exactly as the app in the
  browser, online and offline; no feature MAY depend on being installed.
- **FR-031**: On iPhone and iPad, where the browser offers no install
  prompt, the app MUST instead offer a short "Add to Home Screen" how-to
  (open the Share menu, then choose "Add to Home Screen"); it MUST NOT
  offer it when already opened from the Home Screen. The app added this
  way MUST meet FR-020 and FR-021 like an installed one.

**Accounts and sync while offline** (applies once tier 2 ships)

- **FR-022**: A device that was signed in MUST start offline with the
  account's history and polygons and the sync state "waiting — offline";
  it MUST NOT show the user as signed out because the account cannot be
  reached. Sign-in and sign-up offline MUST say that they need a
  connection.
- **FR-023**: Responses about the account — who is signed in, synced
  data, account forms' answers — MUST NOT be saved as offline content and
  MUST NOT be served to the app from it; offline, the account's data comes
  only from the device copy defined by `sync/user-data`.
- **FR-024**: Signing out while offline MUST be allowed. It MUST first
  show the existing warning about changes still waiting to be sent
  (`sync/user-data`); once confirmed, the account's data MUST be removed
  from the device at once (with FR-025), and the app MUST show the user
  as signed out and MUST NOT act as signed in from then on. Ending the
  session on the server MUST wait for the next connection, MUST survive
  a restart of the app, and MUST happen before anything else is sent for
  an account from that device.
- **FR-025**: Signing out, online or offline (and the account's removal
  under `sync/user-data` FR-024), MUST remove every saved result and
  image from the device together with the account's data; only the app
  itself remains.

**Storage limits**

- **FR-026**: Saved content — results and images together, not the
  user's own data — MUST stay under 50 MB in total, and the least
  recently used saved content MUST be removed first when a new item would
  exceed it (within the order of FR-028).
- **FR-027**: The history, the polygons and waiting sync changes MUST
  never be removed to make room for saved content; when the browser
  refuses to save content, the app MUST go on without it and without an
  error.
- **FR-028**: When saved content must be removed, images whose Annotated
  Image has polygons MUST be removed last: everything else — saved
  results, thumbnails and images without polygons — goes first, least
  recently used first.
- **FR-029**: Once the app is installed (or added to the Home Screen,
  FR-031), the app MUST ask the browser to protect its stored data — above
  all the history and the polygons — from automatic clearing, the first
  time it runs installed. It MUST NOT ask in a browser tab before
  installation. A refusal MUST change nothing the user can see.
- **FR-030**: Waiting sync changes MUST be sent only while the app is
  open, as `sync/user-data` FR-015 specifies — changes left when the app
  was closed are sent the next time it is opened; nothing MUST be sent in
  the background after the app is closed.

### Key Entities _(if the feature involves data)_

- **App Version**: one published build of the whole app; identified so it
  can be shown (FR-018) and compared; exactly one runs in all tabs at a
  time after an update (FR-016).
- **Saved Results**: the results of one normalised phrase kept for
  offline use — its first batch, the total matches, the time fetched; same
  identity as a Search of `search/typeahead-results`; bounded by FR-008.
- **Saved Image**: one larger image or thumbnail of a Result, kept for
  offline use — its size on the device, its last use, and whether its
  Annotated Image (`annotations/polygon-editor`) has polygons.
- **Offline Store**: all Saved Results and Saved Images of the device;
  bounded by FR-026; never holds the user's own data or anything about the
  account.
- **User Data**: the history, the polygons and waiting sync changes —
  defined by their own specs; this feature only promises never to drop it
  for space (FR-027).
- **Connection State**: online or offline, as the device reports it and as
  the app last experienced it; drives FR-009, FR-012 and FR-019.

## Success Criteria _(mandatory)_

- **SC-001**: On a throttled mobile profile, a repeat visit of an unchanged
  version makes the search field accept typing within **1 s** of opening,
  with zero requests for the app itself.
- **SC-002**: The first visit's performance score on a throttled mobile
  profile stays at 90 or above (`search/typeahead-results` SC-007), and the
  time until the search field accepts typing grows by no more than 5 %
  compared with the app without this feature.
- **SC-003**: On a throttled mobile profile with the network off, after
  one complete visit, the app — in the browser or installed — shows the
  search page with history suggestions within **2 s** of opening, in
  100 % of 20 attempts across restarts, in each browser of FR-020.
- **SC-004**: Offline, a phrase with saved results shows them in under
  100 ms (the bar of `search/typeahead-results` SC-003), and opening a
  saved image shows it with its polygons in under 500 ms.
- **SC-005**: Offline, every acceptance scenario of
  `annotations/polygon-editor` passes on a saved image, and every
  scenario of `search/query-history` that does not need a new search
  passes.
- **SC-006**: After a new version is published, an open app shows the
  "New version — Reload" notice within 61 minutes (the hourly check of
  FR-013 plus 1 minute), and an app opened afterwards shows it within
  1 minute of opening; once "Reload" is clicked, 100 % of open tabs run
  the new version as soon as their actions end, and no phrase, polygon or
  waiting change is lost.
- **SC-007**: After any sequence of searches and opened images, the Offline
  Store never exceeds the limit of FR-026, and no phrase or polygon is
  ever removed to make room.
- **SC-008**: An automated installability check reports no missing
  requirement in the browsers of FR-020 that offer installation, the
  "Install app" control and the iPhone/iPad how-to appear exactly where
  FR-020 and FR-031 say, and the installed app's own
  window passes the accessibility bar of the tier 1 specs (no "serious"
  or "critical" violation).
- **SC-009**: Signed in, a session started offline shows the account's
  data and "waiting — offline" in 100 % of attempts, and 20 changes made
  in that session reach the account within `sync/user-data` SC-003 after
  reconnecting.
- **SC-010**: Zero responses about the account are found in the Offline
  Store after any scripted run of sign-in, sync, sign-out and account
  deletion, and the Offline Store is empty after every sign-out, online
  or offline (FR-025).

## Assumptions

- The features this one wraps are `search/typeahead-results`,
  `search/query-history`, `annotations/polygon-editor` (tier 1, shipped)
  and `auth/accounts`, `sync/user-data` (tier 2, in progress). Their
  behaviour does not change; FR-009 (offline search) is the only new state
  a user can see in them, plus the offline indicator (FR-019).
- History and polygons are already kept on the device and survive reloads
  (`search/query-history` FR-021, `annotations/polygon-editor` FR-016);
  this feature only makes the app start without a network to show them.
- Waiting sync changes already survive reloads and restarts
  (`sync/user-data` FR-015); this feature does not redefine them.
- The image library's content is public, so saved results and images hold
  nothing secret about the library; what they reveal is what the user
  looked at (FR-025).
- The app is served over a secure connection when deployed and from the
  local machine in development; both allow starting offline. Public
  deployment is a separate extra, postponed ("may be useful, but not
  now", 2026-12-03).
- One person uses a browser profile, possibly in several tabs at once (as
  in `search/query-history`).
- Browsers decide how much space a site may use and may clear it; the
  limits of FR-026 are the app's own, set below what browsers usually
  grant.
- **For the plan:** NASA images come from another origin. They must be
  stored with cross-origin (CORS) access; stored as opaque responses,
  browsers count each one at a heavily inflated size against the site's
  quota, which would exhaust the space browsers grant long before the
  50 MB of FR-026 and make that limit impossible to measure.

## Out of Scope

- Native mobile apps and app-store distribution — Capacitor, postponed
  (owner, 2026-12-03).
- Push notifications of any kind.
- Searching offline across the library — only saved results can be shown.
- Downloading content the user has not seen ("save this search for
  offline", prefetching images or whole result lists).
- Sharing to the app from other apps, opening files with it, app
  shortcuts, or a link that opens the installed app on a given phrase
  (needs URL sync — a separate extra).
- Saving the viewer's draft polygon across a reload or an update
  (`annotations/polygon-editor` keeps the draft out of storage).
- A page listing what is saved offline or a control to clear it by hand.
- Changing how the image library is reached (an image proxy is a separate
  extra).
- Background sending of waiting changes after the app is closed — they
  are sent at the next opening (owner, 2026-12-04, Q12).
- Using saved results while online, e.g. showing them first and
  refreshing (owner, 2026-12-04, Q5).

## Open Questions

All thirteen answered by the owner on 2026-12-04, quoted from their
selections; recorded in `HANDOFF.md` → Decisions. None is open, but the
spec stays Draft until the owner approves it.

- [x] **Q1** — How installation is offered. "Own button + menu": our
      own "Install app" control, shown only when the browser allows it,
      plus the browser's menu → FR-020, User Story 4 scenario 1.
- [x] **Q2** — Which browsers. "All + instructions for iOS": offline start
      in all current major browsers; installation where offered; a short
      "Add to Home Screen" how-to on iOS → FR-020, FR-031, User Story 4
      scenario 2, SC-003, SC-008.
- [x] **Q3** — The installed app's name. "NASA Image Search", short name
      "NASA Images" → FR-020.
- [x] **Q4** — Which results are saved. "First batch of 20 phrases
      from history": the first batch (50 rows) of the 20 most recently used
      history phrases, at most 7 days old → FR-008, Edge Cases, Key
      Entities.
- [x] **Q5** — Saved results online. "No, only without a network": used only
      offline; online search unchanged → FR-010, Edge Cases, Out of Scope.
- [x] **Q6** — Which images are saved. "Opened + thumbnails, with
      polygons last": every image opened in the viewer plus the
      thumbnails of saved results; images with polygons dropped last →
      FR-011, FR-028.
- [x] **Q7** — The limit. "50 MB" in total for saved results and images →
      FR-026.
- [x] **Q8** — Updates. "A «Reload» message": a "New version — Reload"
      notice, applied on click but never during an action; every tab
      switches; a dismissed notice applies on the next start; checks on
      open and hourly → FR-013, FR-014, FR-016, User Story 3 scenarios 1,
      2, 3 and 6, SC-006.
- [x] **Q9** — Persistent storage. "Only after installation": ask the
      browser to protect history and polygons only once the app is
      installed → FR-029, Edge Cases.
- [x] **Q10** — Sign-out and saved content. "Delete together with the
      account's data" → FR-025, Edge Cases, SC-010.
- [x] **Q11** — Sign-out offline. "Yes, the session closes later":
      allowed; device data removed at once, after the existing warning
      about waiting changes; the server session ended at the next
      connection → FR-024, User Story 5 scenario 4, Edge Cases.
- [x] **Q12** — Background send. "No, on the next opening", as
      `sync/user-data` FR-015 says → FR-030, Out of Scope.
- [x] **Q13** — Targets. "1 s and 2 s": a repeat visit usable within 1 s and
      an offline start within 2 s, on a throttled mobile profile → SC-001,
      SC-003.

## Related

- Plan: [./plan.md](./plan.md) (not started)
- ADRs: none yet
- Wraps: [`search/typeahead-results`](../../search/typeahead-results/spec.md)
  (FR-014, FR-016, FR-017, FR-021, SC-003, SC-007),
  [`search/query-history`](../../search/query-history/spec.md) (FR-021,
  FR-025), [`annotations/polygon-editor`](../../annotations/polygon-editor/spec.md)
  (FR-016, FR-023, SC-004)
- Tier 2 (on their branches): `auth/accounts` (User Story 2, scenario 4),
  `sync/user-data` (FR-010, FR-015, FR-017, FR-020, FR-024, FR-026)
- Owner's words: `HANDOFF.md` → Decisions, 2026-12-03 (extras, Capacitor
  postponed, order of work), 2026-12-04 (draft requested; Q1–Q13 answered)
