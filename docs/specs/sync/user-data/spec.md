---
title: User Data Sync
domain: sync
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-05
plan: ./plan.md
related-adrs: [ADR-0006, ADR-0007, ADR-0009]
supersedes: null
---

# Feature Specification: User Data Sync

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).
>
> **Depends on:** [`auth/accounts`](../../auth/accounts/spec.md) — sign-up,
> sign-in, sessions, sign-out and account deletion. Sync cannot be built
> or tested before it.

## User Scenarios & Testing _(mandatory)_

The user is the same person as in `search/query-history` and
`annotations/polygon-editor`: someone who searches the image library and
outlines regions on images. Today their phrases and polygons live in one
browser on one device. With an account (defined by `auth/accounts`), they
find the same phrases suggested and the same polygons
on every device where they are signed in — and the app still works when
the network or the account service does not.

What is synchronised is decided (owner, 2026-12-03): the **query history**
(every Remembered Phrase with its counts and times) and the **polygons**
(every Annotated Image with its Polygons). Nothing else.

### User Story 1 — My phrases and polygons follow me to another device (Priority: P1)

The user signed in on their laptop, searched for a few phrases and outlined
craters on an image. They sign in on their phone and see the same phrases
suggested and the same polygons on that image.

**Why this priority:** this is the whole point of the feature; without it
an account adds nothing a single browser does not already do.

**Independent Test:** sign in to the same account in two separate browser
profiles; in the first, remember two phrases and draw a polygon on one
image; in the second, see both phrases suggested and the polygon on that
image, in the same place, colour and angle.

**Acceptance Scenarios:**

1. **Given** the user is signed in on devices A and B, **When** a phrase is
   remembered on A, **Then** B suggests it, with the same use count, within
   5 s of B being opened, brought back to the foreground or reconnected
   (FR-009).
2. **Given** the user is signed in on devices A and B, **When** a polygon
   is closed, moved, rotated or deleted on A, **Then** B shows the image
   with exactly the polygons A shows, each vertex within one image pixel.
3. **Given** a phrase is removed or the history is cleared on A, **When**
   B catches up, **Then** B no longer suggests the removed phrases, and no
   later sync brings them back (FR-012).
4. **Given** the user is signed in on a device, **When** they type or
   draw, **Then** suggestions and drawing respond exactly as fast as when
   signed out (FR-013).
5. **Given** B is open in the foreground and idle, **When** a phrase is
   remembered on A, **Then** B is not required to show it until B returns
   to the foreground, reconnects or sends a change of its own (FR-009).

---

### User Story 2 — Using the app without an account changes nothing (Priority: P1)

A visitor who never signs in gets the tier 1 app exactly as specified:
history and polygons stay in their browser and nothing about them leaves
the device.

**Why this priority:** the decision of 2026-12-03 makes the backend an
add-on switched on by a session — the web app must be complete on its own.
The owner confirmed on 2026-12-03 that sync is opt-in.

**Independent Test:** with the account service stopped, run the
acceptance scenarios of `search/query-history` and
`annotations/polygon-editor`; all pass, and no request about history or
polygons leaves the device.

**Acceptance Scenarios:**

1. **Given** the user is not signed in, **When** they search, pick
   suggestions, draw and reload, **Then** every behaviour of the two tier 1
   specs holds and nothing about their history or polygons is sent
   anywhere.
2. **Given** the account service is unreachable, **When** a visitor opens
   the app, **Then** searching, suggestions and drawing work, and the only
   visible difference is that signing in reports the service as
   unavailable.

---

### User Story 3 — Signing in keeps what I already have (Priority: P1)

The user has used the app for a while without an account. They create an
account or sign in, and the phrases and polygons on this device are not
lost — they join whatever the account already holds, automatically and
without a question.

**Why this priority:** every existing user arrives here with local data;
losing it on sign-in would punish them for signing in.

**Independent Test:** remember three phrases and draw on two images while
signed out; sign in to an empty account; see everything still there, and
see it on a second device signed in to the same account.

**Acceptance Scenarios:**

1. **Given** the device holds local data and the account is empty, **When**
   the user signs in, **Then** the account receives all of it and the
   device shows exactly what it showed before.
2. **Given** the device and the account both hold data, **When** the user
   signs in, **Then** both are combined without a question (FR-005), the
   device and the account then hold the same data, and one message says
   how many phrases and images were added (FR-007).
3. **Given** the same phrase exists on the device and in the account,
   **When** they are combined, **Then** one phrase remains, with use and
   open counts added, the earliest first use and the latest last use.
4. **Given** an image has 15 polygons on the device and 10 in the account,
   **When** they are combined, **Then** the image keeps the 20 most
   recently changed polygons and the message names that image (FR-006,
   FR-007).

---

### User Story 4 — Working offline loses nothing (Priority: P2)

The user is signed in on a train with a patchy connection. They keep
searching (when the network allows) and keep drawing on images already
seen. When the connection returns, every change reaches the account
without them doing anything.

**Why this priority:** a sync that drops changes made offline is worse
than no sync; but the common case is online, so it follows P1.

**Independent Test:** sign in, go offline, draw two polygons and remove a
phrase, reload the page while still offline, go online; the account and a
second device show the two polygons and no removed phrase.

**Acceptance Scenarios:**

1. **Given** the user is signed in and offline, **When** they change their
   history or polygons, **Then** the app works as usual and shows that
   changes are waiting to be sent.
2. **Given** changes are waiting and the page is reloaded or the browser
   restarted, **When** the app opens, **Then** the waiting changes are
   still there and still waiting.
3. **Given** changes are waiting, **When** the account becomes reachable,
   **Then** every change is sent exactly once and the state shows "up to
   date" within the limit of SC-003.

---

### User Story 5 — Two devices changed the same thing (Priority: P2)

The user edited a polygon on the laptop while the phone, offline, moved
the same polygon. When both are online, the account settles on one
result by a rule the user can predict, and both devices show it.

**Why this priority:** rare for one person, but the rule must exist or the
devices disagree forever.

**Independent Test:** with two devices signed in and one offline, change
the same polygon on both, bring the offline one back; both devices end up
showing the same polygon, the one the rule (FR-011) selects.

**Acceptance Scenarios:**

1. **Given** the same polygon was moved on A and later rotated on B before
   either synced, **When** both sync, **Then** both devices show B's
   version — the later change wins whole (FR-011).
2. **Given** A changed one polygon and B changed another polygon of the
   same image, **When** both sync, **Then** both changes are kept.
3. **Given** a polygon was deleted on one device and moved earlier on
   another, **When** both sync, **Then** the polygon stays deleted
   (FR-012).
4. **Given** one device's clock is wrong by hours, **When** its changes
   meet another device's, **Then** the outcome is the same as with correct
   clocks (FR-014).

---

### User Story 6 — Signing out and leaving (Priority: P3)

The user signs out of a shared computer, or deletes their account. Their
phrases and polygons leave the device, and the next person to use the
computer does not see or inherit them.

**Why this priority:** needed for trust and for privacy law, but it is
exercised far less often than the stories above.

**Independent Test:** sign in, sync some data, sign out; check what the
device shows (FR-021); sign in as a different account on the same device
and confirm none of the first account's data joins it. Delete an account
and confirm its data can no longer be retrieved by any device.

**Acceptance Scenarios:**

1. **Given** changes are still waiting to be sent, **When** the user signs
   out, **Then** they are warned and can wait for the send to finish or
   sign out anyway (FR-022).
2. **Given** the user is signed in and nothing is waiting, **When** they
   sign out, **Then** the device shows no phrases and no polygons and the
   app keeps working without an account (FR-021).
3. **Given** the user signed out, **When** another person signs in on the
   same device, **Then** none of the first account's phrases or polygons
   are added to the second account (FR-018).
4. **Given** the user deletes their account, **When** any of their devices
   next reaches the account service, **Then** that device stops syncing,
   removes the account's data, and tells the user why (FR-024); the
   account's data can no longer be retrieved by anyone (FR-023).

---

### Edge Cases

- **Offline for the whole session**, including reloads → the app works on
  the device copy; waiting changes survive reloads and restarts (FR-015).
- **The account service is down for hours** → the state shows a failure
  with the time of the last successful sync; retries continue without the
  user, at most every 5 minutes (FR-016); nothing on the device is lost.
- **A phrase is removed on A while B, offline, uses it later** → the later
  use wins: the phrase is back, because the user used it after removing it
  (FR-011, FR-012).
- **The history is cleared on A while B, offline, remembers new phrases
  after the clear** → the new phrases survive; everything older than the
  clear is gone on both.
- **The same phrase is used on A and on B while both are offline** → the
  record changed later wins whole (FR-011); the uses counted only by the
  other device are lost. Accepted: use counts only rank suggestions.
- **The same image has polygons on the device and in the account at first
  sign-in** → both sets are kept on that image; if that makes more than
  20, the 20 most recently changed stay and the message names the image
  (FR-006, FR-007).
- **Combining pushes the history above 100 phrases** → the least recently
  used are dropped, as `search/query-history` already does.
- **Someone else's leftovers on a shared computer** (data made without an
  account by another person) → combined into the account that signs in,
  like any local data (FR-005; owner's choice of 2026-12-03). The message
  of FR-007 shows what was added.
- **A move or rotation is in progress when a change for the same polygon
  arrives** → the incoming change is applied after the action ends; the
  user's action is then a newer change and follows FR-011 (FR-010).
- **Another device changes something while this one is open and idle** →
  this device shows it on its next refresh moment (FR-009) — returning to
  the app, reconnecting or making its own change — not while left open.
- **Two tabs of the same browser are signed in** → each change reaches the
  account once; both tabs show the same state (FR-019).
- **The session expires while changes are waiting** → the changes are
  kept and the account's copy is hidden; the user is asked to sign in
  again; after signing in to the same account the copy returns and the
  changes are sent (FR-017, changed 2026-12-04).
- **A different account signs in on a device that still holds another
  account's copy** (session expired, never signed out) → the user is
  warned that the other account's waiting changes will be lost; that copy
  is removed as on sign-out and never joins the new account (FR-018).
- **The account holds data this version of the app cannot read** (written
  by a newer version on another device) → the device does not overwrite
  or discard it; it stops syncing and asks the user to reload (FR-026).
- **The account is deleted from another device while this one is
  offline** → on reconnect the waiting changes are discarded with a
  message, and the device removes the account's data as on sign-out
  (FR-024).
- **The account already holds 500 annotated images** → polygons on a 501st
  image work on the device and wait there; the user is told once; they are
  sent when the account drops below 500 (FR-027).
- **The first sync after sign-in is large** (100 phrases, hundreds of
  annotated images) on a slow connection → the app stays usable while it
  runs and the state shows "sending".
- **Data in the account breaks the source features' rules** (tampered or
  corrupted) → the device skips that record and notes it in the app's log,
  keeps its own copy and keeps syncing the rest; the record stays in the
  account, and the state may read "up to date"; it never silently empties
  the user's history or polygons (FR-026, changed 2026-12-05).
- **A device's clock is set back by more than a day while changes made
  before wait on it** → the account refuses those changes; the device
  takes them off its waiting changes, keeps its own copy of the data and
  says "Your account refused 1 change; it stays only on this device."
  (or "… N changes; they stay …"); changes made afterwards sync as usual
  (FR-015, FR-026, changed 2026-12-05).
- **A device — or a script holding its session — sends changes far faster
  than a person could** → the account refuses further sends for up to a
  minute; the device keeps its changes, shows that it is retrying and sends
  them once the account accepts again, without the user's action (changed
  2026-12-04).

## Requirements _(mandatory)_

### Functional Requirements

**Accounts and access**

- **FR-001**: Without an account, every requirement of
  `search/query-history` and `annotations/polygon-editor` MUST hold
  unchanged, and no history or polygon data MUST leave the device. Sync is
  opt-in: nothing asks the user to sign in before searching or drawing.
- **FR-002**: Users MUST be able to turn sync on for a device by signing
  in with an email and a password (`auth/accounts`).
- **FR-003**: When signed in, the user's whole query history (every
  Remembered Phrase with its counts and times) and every Annotated Image
  with its Polygons MUST be kept in their account and on every device
  where they are signed in.
- **FR-004**: A user's synced data MUST be readable and changeable only
  through that user's own signed-in sessions.

**First sign-in on a device**

- **FR-005**: When a device that holds local data (made without an
  account) signs in, the local data MUST be combined with the account's
  data automatically, without a question, whether or not the account
  already holds data. After combining, the device copy and the account
  hold the same data.
- **FR-006**: Combining MUST follow the source features' rules: equal
  phrases become one (use and open counts added, earliest first use,
  latest last use) and the history keeps its 100 most recently used
  phrases; an image's polygons from both sides are all kept, except
  copies of the same polygon, which are kept once. When an image would
  hold more than 20 polygons, the 20 most recently changed MUST stay and
  the others MUST be dropped. A device's polygons keep their colour and go above the
  account's polygons, in their own order (changed 2026-12-04).
- **FR-007**: After combining, the user MUST be told in one message how
  many phrases and images were added to the account and, by title, every
  image that lost polygons to the 20-polygon limit.

**Keeping devices in step**

- **FR-008**: Every change the source features remember — a phrase
  remembered, used, opened or removed, the history cleared, a polygon
  closed, moved, rotated or deleted, all polygons of an image removed —
  MUST be sent to the account within 2 s, without any action from the
  user. Intermediate positions of a move or rotation MUST NOT be sent
  (`annotations/polygon-editor` FR-013).
- **FR-009**: A signed-in device MUST fetch changes made on other devices
  when the app is opened, when it returns to the foreground, when the
  connection returns, and each time it sends a change of its own; the
  changes MUST appear within 5 s of that moment, without a reload. A
  device left open in the foreground is not required to show other
  devices' changes until one of those moments.
- **FR-010**: An incoming change MUST NOT interrupt an action in progress
  — typing with suggestions open, a draft polygon, a move or a rotation;
  it MUST be applied when that action ends. The pause applies only to what the tab where the
  action is in progress shows; other tabs of the same browser MUST show the
  incoming changes as usual (changed 2026-12-04).
- **FR-011**: When the same item — one Remembered Phrase, or one Polygon —
  was changed on two devices before they synced, the later change MUST
  win whole and every device MUST end up with that version. Different
  items never overwrite each other.
- **FR-012**: A removal — a phrase removed, the history cleared, a
  polygon deleted, all polygons of an image removed — MUST win over every
  change to the same items made before it, including one that arrives
  later from another device.
- **FR-013**: Sync MUST NOT slow down the source features: suggestions
  within 50 ms of a keystroke (`search/query-history` FR-023) and smooth
  drawing (`annotations/polygon-editor` SC-004) MUST hold while syncing.
- **FR-014**: Which change is "later" (FR-011, FR-012) MUST NOT depend on
  the devices' clocks being set correctly, and a device MUST sync whatever
  its clock says, however far it is off (changed 2026-12-05).

**Offline, failures and state**

- **FR-015**: While the device is offline or the account cannot be
  reached, the app MUST keep working on the device's copy; changes MUST
  wait on the device, survive a reload and a browser restart, and be sent
  exactly once: within 10 s of the device's own connection returning;
  when only the account was unreachable, at the next retry of FR-016
  (changed 2026-12-04). A change the account refuses (FR-026) MUST leave
  the waiting changes, so it never holds back the changes after it; the
  device keeps its own copy of the data and tells the user how many
  changes were refused: "Your account refused 1 change; it stays only on
  this device." / "Your account refused N changes; they stay only on this
  device." (changed 2026-12-05). When the account refuses a send without
  saying which change, no change leaves the waiting changes and sync stops
  with a request to reload (changed 2026-12-05).
- **FR-016**: Failed sends MUST be retried without the user's action: the
  first retry after 5 s, each next wait doubled, never more than 5 min
  apart.
- **FR-017**: When the session expires, the device copy and waiting
  changes MUST be kept but hidden until the same account signs in again:
  meanwhile the device shows no history and no polygons of that account,
  exactly like a signed-out device, and work done there stays on the device
  without an account. After signing in to the same account, the copy is
  shown again and the waiting changes MUST be sent; the work done meanwhile
  joins as device data on sign-in (FR-005). A different account signing in
  is handled by FR-018 (changed 2026-12-04).
- **FR-018**: Data made under one account MUST NOT be added to a different
  account. Signing in as a different account on a device that still holds
  another account's copy MUST first warn about that account's waiting
  changes, then remove that copy as on sign-out (FR-021).
- **FR-019**: Several tabs of the same browser profile MUST send each
  change once and MUST show the same synced state
  (`search/query-history` FR-025 extended to the account).
- **FR-020**: While signed in, the user MUST be able to see whether their
  data is up to date, being sent, waiting (offline or over the quota), or
  failed, and the shown state MUST be correct within 1 s of it changing; a
  failure MUST say whether the user needs to act (sign in again, reload)
  and how. It MUST NOT say that data is being sent while nothing is being
  sent or about to be (changed 2026-12-05). A message about what sync did
  (FR-007, FR-015, FR-027, the polygons kept on an image) MUST appear once,
  in the tab the user is looking at, not only in the tab that did the work
  (changed 2026-12-05).

**Signing out and leaving**

- **FR-021**: Signing out MUST remove the account's history and polygons
  from the device; the device MUST then show an empty history and no
  polygons, exactly as a device that was never used, and MUST keep working
  without an account.
- **FR-022**: When changes are waiting at sign-out (including polygons
  waiting for quota, FR-027), the user MUST be warned how many will be
  lost and offered to wait for them or to sign out anyway; the choice
  that keeps the changes MUST be the default.
- **FR-023**: Deleting the account (`auth/accounts`) MUST erase all of its
  synced data at once and permanently: from that moment no device or
  session can retrieve any of it, and it cannot be restored.
- **FR-024**: A device whose account no longer exists MUST stop syncing,
  discard waiting changes for that account, remove the account's data as
  on sign-out (FR-021) and tell the user why.
- **FR-025**: Synced data MUST be kept for as long as the account exists,
  however long nobody signs in; it is erased only by account deletion
  (FR-023).

**Validity, versions and limits**

- **FR-026**: The account MUST accept only data that satisfies the shapes
  and limits of the source features — use counts are whole numbers from 1
  and open counts from 0, a phrase's first use is not after its last use,
  vertices are finite and within the image's frame plus room for any
  rotation, an angle is within half a turn either way, a colour is one of
  the palette's, and identifiers are 1 to 200 characters (changed
  2026-12-04); every time is a whole number of milliseconds from 0, and a
  polygon is created no later than it last changed (changed 2026-12-05).
  A change made, read on the account's clock (its device's clock corrected
  by how far that clock is off, FR-014), more than a day ahead of the
  account's clock is refused — a device's own clock may be off by any
  amount; only a clock set back by more than a day between making a change
  and sending it is refused (changed 2026-12-05). A device MUST NOT
  overwrite or discard account data it cannot read: it skips one record it
  cannot read, notes it in the app's log, and keeps syncing the rest, while
  the record stays in the account (changed 2026-12-05); data from an older version MUST be
  upgraded, never dropped; data from a newer version MUST stop sync on
  that device with a request to reload the app.
- **FR-027**: An account MUST hold at most 500 Annotated Images (images
  with at least one polygon). Polygons on further images MUST keep working
  on the device, wait there as unsent changes, and be sent once the
  account holds fewer than 500; the user MUST be told the first time an
  image does not fit, and the sync state MUST show "waiting — over the
  quota" while any image waits.

### Key Entities _(if the feature involves data)_

- **Account**: one person's identity, defined by `auth/accounts`; owns
  exactly one Synced Copy.
- **Synced Copy**: the account's authoritative history (Remembered
  Phrases, as in `search/query-history`) and annotations (at most 500
  Annotated Images with Polygons, as in `annotations/polygon-editor`);
  same rules and limits as on a device.
- **Device Copy**: what one browser profile holds — either anonymous
  (no account) or belonging to exactly one Account; never both.
- **Pending Change**: a change made on a device and not yet confirmed by
  the account; belongs to the Account it was made under; survives reloads.
- **Removal**: the record that a phrase, the whole history, a polygon or
  all polygons of an image were removed, and when — so an older change
  cannot bring the item back (FR-012).
- **Sync State**: per device — up to date, sending, waiting (offline or
  over the quota), failed (with reason and the time of the last success),
  or signed out.

## Success Criteria _(mandatory)_

- **SC-001**: A change made on one device is shown on another signed-in
  device within 5 s of that device being opened, brought back to the
  foreground or reconnected.
- **SC-002**: Signing in on a device with 100 phrases and 50 annotated
  images into an account with different data loses no phrase or polygon
  other than those the 100-phrase and 20-polygon limits drop, and the
  message names every image that lost polygons.
- **SC-003**: Twenty changes made offline reach the account within 10 s
  of the connection returning, none duplicated and none lost, including
  across a reload made while offline.
- **SC-004**: In a scripted run of 200 random changes, removals and
  conflicts across three devices with clocks skewed by up to an hour,
  every device ends with identical data and no removed item reappears
  unless it was used or changed again after its removal.
- **SC-005**: Signed in and syncing, suggestions still appear within 50 ms
  of a keystroke with 100 phrases, and 95 % of drawing frames still
  render within the limit of `annotations/polygon-editor` SC-004.
- **SC-006**: Without an account, the app sends zero requests about
  history or polygons to anyone, and passes every acceptance scenario of
  the two tier 1 specs with the account service stopped.
- **SC-007**: No request made with one account's session reads or changes
  another account's data, in 100 % of the attempts the acceptance tests
  make.
- **SC-008**: The sync state shown to the user matches reality within 1 s
  of each change of state (going offline, coming back, a failure).
- **SC-009**: Immediately after account deletion, none of its data can be
  retrieved by any device or session.
- **SC-010**: After sign-out, the device shows zero phrases and zero
  polygons of the account, and a different account signing in next
  receives none of them.

## Assumptions

- `auth/accounts` provides sign-up, sign-in with email and password,
  sessions, sign-out and account deletion; this spec only states what
  sync needs from them. This spec cannot be implemented before it.
- One account belongs to one person, who uses up to a handful of devices;
  data is never shared between accounts.
- Volumes are those of the source features: at most 100 phrases; at most
  20 polygons of 50 vertices per image; at most 500 annotated images in
  an account (the device itself stays unbounded).
- The search itself does not go through the account service; only history
  and polygons are synced (decision of 2026-12-03).
- The rules for combining equal phrases already exist
  (`search/query-history` FR-022) and are reused as they are.
- Images are identified by the library's stable identity
  (`annotations/polygon-editor` FR-014), which is the same on every device.

## Out of Scope

- Sharing history or polygons with other users, collaboration, or
  real-time co-editing of one image by two people.
- Live updates of a device left open while another device changes data
  (FR-009 refreshes only at the listed moments).
- Asking the user how to combine at first sign-in (FR-005 always
  combines).
- A history of versions, undo of a synced change, or restoring deleted
  data.
- Erasing synced data while keeping the account; erasing data of unused
  accounts.
- Exporting or importing data.
- Syncing anything else: search results, cached images, settings, theme,
  the open viewer or the current search.
- End-to-end encryption of the synced data.
- Administration, support tools, or usage analytics.
- Sign-up, password recovery and session rules — `auth/accounts`.
- Native mobile apps (Capacitor is postponed — `HANDOFF.md`).

## Open Questions

None. The owner answered all eleven on 2026-12-03 ("1. A 2. A 3. A 4. A 5. A 6. B 7. B 8. A 9. A 10. A 11. all") — `HANDOFF.md` → Decisions.

## Related

- Plan: [./plan.md](./plan.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0006](../../../adr/0006-sqlite-through-drizzle-on-better-sqlite3.md)
  (storage), [ADR-0007](../../../adr/0007-opaque-session-cookie-over-jwt.md)
  (session), [ADR-0009](../../../adr/0009-per-item-sync-with-server-rebased-change-times.md)
  (sync protocol)
- Upstream: [`search/query-history`](../../search/query-history/spec.md)
  (FR-021, FR-022, FR-023, FR-025),
  [`annotations/polygon-editor`](../../annotations/polygon-editor/spec.md)
  (FR-011, FR-013–FR-017, SC-004)
- Depends on: [`auth/accounts`](../../auth/accounts/spec.md) (Implemented)
