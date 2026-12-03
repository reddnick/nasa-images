---
title: User Data Sync
domain: sync
status: Draft
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-03
plan: ./plan.md
related-adrs: []
supersedes: null
---

# Feature Specification: User Data Sync

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).
>
> **Source:** not in the core assignment — this is tier 2, beyond the
> candidate's scope. Owner, 2026-12-03, in the owner's words
> translated from the chat:
> "it would be good to integrate a backend if it fits — maybe
> add users, authorisation, caching together with the front end"; then
> "yes" to option A: the web app keeps calling the image library directly,
> and the backend only holds accounts, sessions and **per-user sync of
> query history and polygons**. Order of work, owner, 2026-12-03: tier 1
> first, then tier 2. Both decisions: `HANDOFF.md` → Decisions.

## User Scenarios & Testing _(mandatory)_

The user is the same person as in `search/query-history` and
`annotations/polygon-editor`: someone who searches the image library and
outlines regions on images. Today their phrases and polygons live in one
browser on one device. With an account (defined by `auth/accounts`, not
yet written), they find the same phrases suggested and the same polygons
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
   the freshness limit (FR-009).
2. **Given** the user is signed in on devices A and B, **When** a polygon
   is closed, moved, rotated or deleted on A, **Then** B shows the image
   with exactly the polygons A shows, each vertex within one image pixel.
3. **Given** a phrase is removed or the history is cleared on A, **When**
   B catches up, **Then** B no longer suggests the removed phrases, and no
   later sync brings them back (FR-012).
4. **Given** the user is signed in on a device, **When** they type or
   draw, **Then** suggestions and drawing respond exactly as fast as when
   signed out (FR-013).

---

### User Story 2 — Using the app without an account changes nothing (Priority: P1)

A visitor who never signs in gets the tier 1 app exactly as specified:
history and polygons stay in their browser and nothing about them leaves
the device.

**Why this priority:** the decision of 2026-12-03 makes the backend an
add-on switched on by a session — the web app must be complete on its own.
Confirmation of this story is Q2 below.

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
lost — they join whatever the account already holds, by the rule chosen
in Q3.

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
   signs in, **Then** the outcome follows the first-sign-in rule (FR-005)
   and the user is told in one message what was combined (FR-007).
3. **Given** the same phrase exists on the device and in the account,
   **When** they are combined, **Then** one phrase remains, with use and
   open counts added, the earliest first use and the latest last use.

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

1. **Given** the same item was changed on two devices before either synced,
   **When** both sync, **Then** both devices show the same version,
   selected by FR-011.
2. **Given** a polygon was deleted on one device and moved earlier on
   another, **When** both sync, **Then** the polygon stays deleted
   (FR-012).
3. **Given** one device's clock is wrong by hours, **When** its changes
   meet another device's, **Then** the outcome is the same as with correct
   clocks (FR-014).

---

### User Story 6 — Signing out and leaving (Priority: P3)

The user signs out of a shared computer, or deletes their account. What
stays on the device and in the account follows a stated rule, and the
next person to use the computer does not see or inherit their data.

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
2. **Given** the user signed out, **When** another person signs in on the
   same device, **Then** none of the first account's phrases or polygons
   are added to the second account (FR-018).
3. **Given** the user deletes their account, **When** any of their devices
   next reaches the account service, **Then** that device stops syncing,
   applies the sign-out rule and tells the user why (FR-024).

---

### Edge Cases

- **Offline for the whole session**, including reloads → the app works on
  the device copy; waiting changes survive reloads and restarts (FR-015).
- **The account service is down for hours** → the state shows a failure
  with the time of the last successful sync; retries continue without the
  user (FR-016); nothing on the device is lost.
- **A phrase is removed on A while B, offline, uses it later** → the later
  use wins: the phrase is back, because the user used it after removing it
  (FR-011, FR-012).
- **The history is cleared on A while B, offline, remembers new phrases
  after the clear** → the new phrases survive; everything older than the
  clear is gone on both.
- **The same image has polygons on the device and in the account at first
  sign-in** → both sets are kept on that image, subject to the
  20-polygon limit of `annotations/polygon-editor` FR-011 (FR-006, Q4).
- **Combining pushes the history above 100 phrases** → the least recently
  used are dropped, as `search/query-history` already does.
- **A move or rotation is in progress when a change for the same polygon
  arrives** → the incoming change is applied after the action ends; the
  user's action is then a newer change and follows FR-011 (FR-010).
- **Two tabs of the same browser are signed in** → each change reaches the
  account once; both tabs show the same state (FR-019).
- **The session expires while changes are waiting** → the changes are
  kept; the user is asked to sign in again; after signing in to the same
  account they are sent (FR-017).
- **A different account signs in on a device that still holds another
  account's copy** (session expired, never signed out) → the other
  account's copy and its waiting changes never join the new account
  (FR-018).
- **The account holds data this version of the app cannot read** (written
  by a newer version on another device) → the device does not overwrite
  or discard it; it stops syncing and asks the user to reload (FR-026).
- **The account is deleted from another device while this one is
  offline** → on reconnect the waiting changes are discarded with a
  message; the device applies the sign-out rule (FR-024).
- **The account reaches its quota** → the device keeps working; what does
  not fit stays on the device and the user is told (FR-027, Q10).
- **The first sync after sign-in is large** (100 phrases, hundreds of
  annotated images) on a slow connection → the app stays usable while it
  runs and the state shows progress.
- **Data in the account breaks the source features' rules** (tampered or
  corrupted) → the device refuses it, keeps its own copy and reports a
  sync failure; it never silently empties the user's history or polygons.

## Requirements _(mandatory)_

### Functional Requirements

**Accounts and access**

- **FR-001**: Without an account, every requirement of
  `search/query-history` and `annotations/polygon-editor` MUST hold
  unchanged, and no history or polygon data MUST leave the device.
  [NEEDS CLARIFICATION: Q2 — does use without an account stay possible?]
- **FR-002**: Users MUST be able to turn sync on for a device by signing
  in, with the method `auth/accounts` defines. [NEEDS CLARIFICATION: Q1 —
  sign-in method]
- **FR-003**: When signed in, the user's whole query history (every
  Remembered Phrase with its counts and times) and every Annotated Image
  with its Polygons MUST be kept in their account and on every device
  where they are signed in.
- **FR-004**: A user's synced data MUST be readable and changeable only
  through that user's own signed-in sessions.

**First sign-in on a device**

- **FR-005**: On the first sign-in on a device that holds local data, the
  local data and the account's data MUST be combined by the first-sign-in
  rule. [NEEDS CLARIFICATION: Q3 — combine automatically, ask, or let the
  account win]
- **FR-006**: Combining MUST follow the source features' rules: equal
  phrases become one (use and open counts added, earliest first use,
  latest last use) and the history keeps its 100 most recently used
  phrases; an image's polygons from both sides are all kept, except
  copies of the same polygon, which are kept once. [NEEDS CLARIFICATION:
  Q4 — which polygons remain when an image would exceed 20]
- **FR-007**: After combining, the user MUST be told in one message what
  was added to the account and what, if anything, was dropped.

**Keeping devices in step**

- **FR-008**: Every change the source features remember — a phrase
  remembered, used, opened or removed, the history cleared, a polygon
  closed, moved, rotated or deleted, all polygons of an image removed —
  MUST be sent to the account without any action from the user.
  Intermediate positions of a move or rotation MUST NOT be sent
  (`annotations/polygon-editor` FR-013).
- **FR-009**: Changes made on other devices MUST appear on this device
  without a reload. [NEEDS CLARIFICATION: Q6 — when: live, on opening /
  returning to the app, or on demand]
- **FR-010**: An incoming change MUST NOT interrupt an action in progress
  — typing with suggestions open, a draft polygon, a move or a rotation;
  it MUST be applied when that action ends.
- **FR-011**: When the same item was changed on two devices before they
  synced, every device MUST end up with the same version, chosen by one
  rule. [NEEDS CLARIFICATION: Q5 — conflict rule]
- **FR-012**: A removal — a phrase removed, the history cleared, a
  polygon deleted, all polygons of an image removed — MUST NOT be undone
  by a change made before it that arrives later from another device.
- **FR-013**: Sync MUST NOT slow down the source features: suggestions
  within 50 ms of a keystroke (`search/query-history` FR-023) and smooth
  drawing (`annotations/polygon-editor` SC-004) MUST hold while syncing.
- **FR-014**: The outcome of combining and of conflicts MUST NOT depend on
  the devices' clocks being set correctly.

**Offline, failures and state**

- **FR-015**: While the device is offline or the account cannot be
  reached, the app MUST keep working on the device's copy; changes MUST
  wait on the device, survive a reload and a browser restart, and be sent
  exactly once when the account is reachable again.
- **FR-016**: Failed sends MUST be retried without the user's action, at
  growing intervals. [NEEDS CLARIFICATION: Q11 — retry timing]
- **FR-017**: When the session expires, the device copy and waiting
  changes MUST be kept and the user asked to sign in again; after signing
  in to the same account, the waiting changes MUST be sent.
- **FR-018**: Data made under one account, or without an account on a
  device where another account was signed in, MUST NOT be added to a
  different account without the user explicitly choosing it.
- **FR-019**: Several tabs of the same browser profile MUST send each
  change once and MUST show the same synced state
  (`search/query-history` FR-025 extended to the account).
- **FR-020**: The user MUST be able to see, at any time while signed in,
  whether their data is up to date, being sent, waiting (offline), or
  failed; a failure MUST say whether the user needs to act (sign in
  again, free space) and how.

**Signing out and leaving**

- **FR-021**: Signing out MUST leave the device in the state the sign-out
  rule defines. [NEEDS CLARIFICATION: Q7 — keep or remove the device copy]
- **FR-022**: When changes are waiting at sign-out, the user MUST be
  warned and offered to wait for them or to sign out anyway; the choice
  that keeps the changes MUST be the default.
- **FR-023**: Deleting the account (`auth/accounts`) MUST erase all of its
  synced data. [NEEDS CLARIFICATION: Q8 — immediately or after a grace
  period; and whether data can be deleted without deleting the account]
- **FR-024**: A device whose account no longer exists MUST stop syncing,
  discard waiting changes for that account, apply the sign-out rule and
  tell the user why.
- **FR-025**: Synced data of an account nobody signs in to MUST be kept or
  erased by the retention rule. [NEEDS CLARIFICATION: Q9 — retention]

**Validity, versions and limits**

- **FR-026**: The account MUST accept only data that satisfies the shapes
  and limits of the source features. A device MUST NOT overwrite or
  discard account data it cannot read; data from an older version MUST be
  upgraded, never dropped; data from a newer version MUST stop sync on
  that device with a request to reload the app.
- **FR-027**: An account MUST have a storage quota; reaching it MUST NOT
  stop the app working on the device. [NEEDS CLARIFICATION: Q10 — quota]

### Key Entities _(if the feature involves data)_

- **Account**: one person's identity, defined by `auth/accounts`; owns
  exactly one Synced Copy.
- **Synced Copy**: the account's authoritative history (Remembered
  Phrases, as in `search/query-history`) and annotations (Annotated Images
  with Polygons, as in `annotations/polygon-editor`); same rules and
  limits as on a device.
- **Device Copy**: what one browser profile holds — either anonymous
  (no account) or belonging to exactly one Account; never both.
- **Pending Change**: a change made on a device and not yet confirmed by
  the account; belongs to the Account it was made under; survives reloads.
- **Removal**: the record that a phrase, the whole history, a polygon or
  all polygons of an image were removed, and when — so an older change
  cannot bring the item back (FR-012).
- **Sync State**: per device — up to date, sending, waiting (offline),
  failed (with reason and the time of the last success), or signed out.

## Success Criteria _(mandatory)_

Numbers marked † are proposed defaults awaiting Q11.

- **SC-001**: A change made on one device is shown on another signed-in
  device within 5 s† of that device being opened or brought back to the
  foreground (or within 5 s† at all times, if Q6 chooses live updates).
- **SC-002**: Signing in on a device with 100 phrases and 50 annotated
  images into an account with different data loses no phrase or polygon
  other than those the stated limits drop, and the user's message names
  every drop.
- **SC-003**: Twenty changes made offline reach the account within 10 s†
  of the connection returning, none duplicated and none lost, including
  across a reload made while offline.
- **SC-004**: In a scripted run of 200 random changes, removals and
  conflicts across three devices with skewed clocks, every device ends
  with identical data and no removed item reappears unless it was used
  again after its removal.
- **SC-005**: Signed in and syncing, suggestions still appear within 50 ms
  of a keystroke with 100 phrases, and 95 % of drawing frames still
  render within the limit of `annotations/polygon-editor` SC-004.
- **SC-006**: Without an account, the app sends zero requests about
  history or polygons to anyone, and passes every acceptance scenario of
  the two tier 1 specs with the account service stopped.
- **SC-007**: No request made with one account's session reads or changes
  another account's data, in 100 % of the attempts the acceptance tests
  make.
- **SC-008**: The sync state shown to the user matches reality within 1 s†
  of each change of state (going offline, coming back, a failure).
- **SC-009**: After account deletion, none of its data can be retrieved by
  any device or session (timing per Q8).

## Assumptions

- `auth/accounts` (spec not yet written) provides sign-up, sign-in,
  sessions, sign-out and account deletion; this spec only states what
  sync needs from them.
- One account belongs to one person, who uses up to a handful of devices;
  data is never shared between accounts.
- Volumes are those of the source features: at most 100 phrases; at most
  20 polygons of 50 vertices per image; the number of annotated images is
  unbounded on a device today and is bounded in the account by Q10.
- The search itself does not go through the account service; only history
  and polygons are synced (decision of 2026-12-03).
- The rules for combining equal phrases already exist
  (`search/query-history` FR-022) and are reused as they are.
- Images are identified by the library's stable identity
  (`annotations/polygon-editor` FR-014), which is the same on every device.

## Out of Scope

- Sharing history or polygons with other users, collaboration, or
  real-time co-editing of one image by two people.
- A history of versions, undo of a synced change, or restoring deleted
  data (unless Q8 chooses a grace period).
- Exporting or importing data.
- Syncing anything else: search results, cached images, settings, theme,
  the open viewer or the current search.
- End-to-end encryption of the synced data.
- Administration, support tools, or usage analytics.
- Sign-up, password recovery and session rules — `auth/accounts`.
- Native mobile apps (Capacitor is postponed — `HANDOFF.md`).

## Open Questions

Each `[NEEDS CLARIFICATION]` above maps to one question. Recommendation
first; the owner's answers go to `HANDOFF.md` → Decisions.

- [ ] **Q1 — Sign-in method** (shared with `auth/accounts`). A: email and
      password; B: one-time code or link sent by email; C: an external
      provider (GitHub or Google). _Recommended: A — no mail service or
      third-party registration needed to run the reference._
- [ ] **Q2 — Use without an account.** A: fully usable without an
      account, sync is opt-in; B: an account is required before the first
      search. _Recommended: A — follows the 2026-12-03 decision that the
      backend is an add-on switched on by a session._
- [ ] **Q3 — First sign-in with local data.** A: combine automatically;
      B: ask — combine / keep only the account's / keep only this
      device's; C: the account wins and local data is discarded after a
      confirmation. _Recommended: A when the account is empty, B when both
      hold data — no question in the common case, no silent merge of a
      stranger's leftovers._
- [ ] **Q4 — An image exceeds 20 polygons after combining.** A: keep the
      20 most recently changed and name the image in the message; B: keep
      the account's first, then the device's up to 20; C: keep all and
      refuse new polygons until fewer than 20. _Recommended: A — keeps the
      existing limit, the newest work wins, and the user is told._
- [ ] **Q5 — Conflict rule between devices.** A: the latest change wins
      per item (one phrase, one polygon), a removal beats older changes;
      B: the latest change wins per whole collection (the history, or all
      polygons of one image); C: keep both versions and ask the user.
      _Recommended: A — predictable, loses only the older edit of the very
      same item._
- [ ] **Q6 — How fresh other devices are.** A: live — open devices update
      within seconds without any action; B: on opening the app, on
      returning to it, on reconnecting and after each own change; C: only
      on a "sync now" control. _Recommended: B — covers moving between
      devices without a permanent connection._
- [ ] **Q7 — Sign-out.** A: the device keeps the data as local,
      account-free data; B: the account's data is removed from this
      device; C: ask at every sign-out. _Recommended: B — safe on shared
      computers and prevents FR-018 leaks into the next account._
- [ ] **Q8 — Deleting data.** A: account deletion erases synced data
      immediately and permanently; B: 30-day grace period, restorable by
      signing in; C: A plus a separate "delete my synced data, keep the
      account". _Recommended: A — simplest to state and to verify._
- [ ] **Q9 — Retention of unused accounts.** A: kept until the user
      deletes them; B: erased after 12 months without a sign-in; C: erased
      after 24 months. _Recommended: A — the reference is not a public
      service; revisit if it is deployed._
- [ ] **Q10 — Quota per account.** A: at most 500 annotated images;
      beyond that, new images' polygons stay on the device only, with a
      message; B: a total size cap (1 MB per account); C: no cap beyond
      the existing per-image and history limits. _Recommended: A — a
      number the user can understand, and it bounds storage._
- [ ] **Q11 — Timing defaults (†).** Changes sent within 2 s; retries
      after 5 s, doubling to at most 5 min; other devices up to date
      within 5 s of being opened or brought forward; offline changes sent
      within 10 s of reconnecting; sync state correct within 1 s.
      _Recommended: accept all._

## Related

- Plan: [./plan.md](./plan.md) (not yet written)
- ADRs: backend shape and storage — to come (`HANDOFF.md` → Decisions,
  2026-12-03)
- Upstream: [`search/query-history`](../../search/query-history/spec.md)
  (FR-021, FR-022, FR-023, FR-025),
  [`annotations/polygon-editor`](../../annotations/polygon-editor/spec.md)
  (FR-011, FR-013–FR-017, SC-004)
- Depends on: `auth/accounts` (not yet written)
