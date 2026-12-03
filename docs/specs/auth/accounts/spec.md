---
title: Accounts
domain: auth
status: Draft
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-03
plan: ./plan.md
related-adrs: []
supersedes: null
---

# Feature Specification: Accounts

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).
>
> **Source:** not in the core assignment — tier 2. Owner, 2026-12-03, in the owner's words
> translated from the chat:
> "it would be good to integrate a backend if it fits —
> maybe add users, authorisation …"; then "yes" to option A: the backend
> holds accounts, sessions and per-user sync. Owner, 2026-12-03, answering
> `sync/user-data` Q1: sign-in by **email and password**; Q2: the app stays
> fully usable without an account. `HANDOFF.md` → Decisions.
>
> **Serves:** [`sync/user-data`](../../sync/user-data/spec.md) — this spec
> provides exactly what sync needs (FR-002, FR-017, FR-018, FR-021,
> FR-023, FR-024 there) and nothing more. No mail service is assumed.

## User Scenarios & Testing _(mandatory)_

The user is the person who already searches and draws without an account
and now wants their phrases and polygons on another device. An account is
only a key to their synced data: it holds an email, a password and the
sessions of the devices signed in to it. Nothing in the app requires it.

### User Story 1 — Create an account (Priority: P1)

The user opens "sign up", enters an email and a password, and is signed
in on this device straight away; sync starts (`sync/user-data` FR-005).

**Why this priority:** without an account there is nothing to sync to.

**Independent Test:** sign up with a new email and a valid password; the
app shows that this device is signed in with that email; reload; it is
still signed in.

**Acceptance Scenarios:**

1. **Given** the email is not registered, **When** the user signs up with
   a password that meets the rules, **Then** the account is created and
   this device is signed in to it.
2. **Given** the password breaks the rules (FR-003), **When** the user
   submits, **Then** nothing is created and the message names the rule
   that failed.
3. **Given** the email is already registered, **When** the user signs up
   with it, **Then** no second account is created and the user sees the
   message chosen by FR-004.
4. **Given** "Ann@Example.com " was registered, **When** someone signs up
   with "ann@example.com", **Then** it counts as the same email (FR-002).

---

### User Story 2 — Sign in and sign out (Priority: P1)

On a second device the user signs in with the same email and password and
gets their data. On a shared computer they sign out and leave nothing
behind (`sync/user-data` FR-021).

**Why this priority:** sign-in is how a second device joins; sign-out is
how a shared device is left safely.

**Independent Test:** sign in on a second browser profile; the app shows
the email it is signed in with; sign out; the app shows "not signed in"
and keeps working.

**Acceptance Scenarios:**

1. **Given** an account exists, **When** the user signs in with its email
   and password, **Then** this device is signed in and the app shows the
   email it is signed in with.
2. **Given** the password is wrong or the email is unknown, **When** the
   user signs in, **Then** sign-in fails with the same message in both
   cases (FR-012).
3. **Given** the device is signed in, **When** the user signs out, **Then**
   this device's session ends at once, every tab of this browser shows
   "not signed in", and any later use of the ended session is refused.
4. **Given** the account service is unreachable, **When** the user tries
   to sign in, **Then** they are told the service is unavailable and the
   app keeps working without an account.

---

### User Story 3 — Stay signed in, and expire safely (Priority: P2)

The user does not want to sign in every day; they also expect a device
they stopped using to stop being signed in eventually.

**Why this priority:** sync is only useful if the session outlives a
reload; a session that never ends is a risk on a lost device.

**Independent Test:** sign in, reload, restart the browser — still signed
in; let the session reach its expiry — the app asks to sign in again and
keeps the device's data and waiting changes (`sync/user-data` FR-017).

**Acceptance Scenarios:**

1. **Given** the device is signed in, **When** the page is reloaded or the
   browser restarted, **Then** it is still signed in, as long as the
   session has not expired (FR-008).
2. **Given** the session has expired, **When** the app next talks to the
   account, **Then** the user is asked to sign in again and nothing on the
   device is lost.
3. **Given** the user signs in again with the same account after expiry,
   **When** sign-in succeeds, **Then** sync resumes with the waiting
   changes.

---

### User Story 4 — Forgotten password (Priority: P2)

The user cannot remember their password. They regain access by the
method chosen in Q5, or learn plainly that access cannot be regained.

**Why this priority:** without it a forgotten password silently strands
the user's synced data.

**Independent Test:** per Q5.

**Acceptance Scenarios:**

1. **Given** the user forgot the password, **When** they follow "forgot
   password", **Then** they can set a new one by the Q5 method, or are
   told clearly that it cannot be recovered (FR-014).
2. **Given** a new password was set, **When** it takes effect, **Then**
   every other session of the account ends (FR-015).

---

### User Story 5 — Change the password (Priority: P3)

A signed-in user changes their password, for example after typing it on
a computer they do not trust.

**Why this priority:** useful hygiene; rare.

**Independent Test:** change the password on device A; device B is
signed out; signing in with the old password fails, with the new one
succeeds.

**Acceptance Scenarios:**

1. **Given** the user is signed in, **When** they enter the current
   password and a new one that meets the rules, **Then** the password
   changes, this device stays signed in, and every other session ends
   (FR-015).
2. **Given** the current password entered is wrong, **When** they submit,
   **Then** nothing changes.

---

### User Story 6 — Delete the account (Priority: P3)

The user wants to leave. They delete the account; it and all its synced
data are gone at once and for good (`sync/user-data` FR-023).

**Why this priority:** required for trust and privacy; exercised rarely.

**Independent Test:** delete the account on device A; A is signed out
with an empty history; B is told on its next contact that the account no
longer exists; signing in with the old email and password fails.

**Acceptance Scenarios:**

1. **Given** the user is signed in, **When** they choose "delete account"
   and confirm as FR-017 requires, **Then** the account, its sessions and
   its synced data are erased at once and this device is signed out.
2. **Given** the account was deleted, **When** any device uses one of its
   sessions, **Then** the request is refused as "account no longer exists"
   (`sync/user-data` FR-024).
3. **Given** the account was deleted, **When** someone signs up with the
   same email, **Then** a new, empty account is created.

---

### Edge Cases

- **Email typed with capitals or surrounding spaces** → treated as the
  same email as its trimmed, lower-case form (FR-002).
- **A password with leading or trailing spaces** → kept exactly as typed;
  it is the user's secret, not to be "cleaned".
- **A password longer than the maximum** (FR-003) → refused with the
  rule's message, never silently cut.
- **Many failed sign-ins for one email** → slowed or paused by FR-011,
  with the message saying when to try again; the real owner is never
  locked out for longer than the stated limit.
- **Signing out in one tab** → every tab of the same browser profile
  shows "not signed in" without a reload.
- **Signing in as a different account on a device that still holds
  another account's data** → handled by `sync/user-data` FR-018.
- **The account is deleted while another device is offline** → that
  device learns it on reconnect (`sync/user-data` FR-024).
- **Password forgotten and the recovery route also lost** (Q5) → the
  account cannot be reached; the user may create a new one. The old
  account stays until deleted (`sync/user-data` FR-025) — no one can
  delete it without signing in.
- **The browser refuses to keep the session** (private window, storage
  blocked) → the user is signed in for this page only and is told it
  will not survive a reload.
- **The account service is slow** → every account form shows that it is
  working, and can be cancelled without leaving a half-created account.

## Requirements _(mandatory)_

### Functional Requirements

**Sign-up**

- **FR-001**: Users MUST be able to create an account with an email and a
  password; on success this device MUST be signed in to it. Creating an
  account MUST NOT be needed for any tier 1 capability.
- **FR-002**: An email MUST be trimmed and compared without regard to
  letter case; at most one account per email. The email MUST look like an
  address (something@something.something) and be at most 254 characters.
- **FR-003**: Passwords MUST follow the password rules. [NEEDS
  CLARIFICATION: Q1 — length and other rules]
- **FR-004**: Signing up with a registered email MUST NOT create an account
  or change the existing one. [NEEDS CLARIFICATION: Q7 — say "already
  registered" or a generic message]
- **FR-005**: Whether the email must be confirmed before the account works.
  [NEEDS CLARIFICATION: Q4 — email verification without a mail service]
- **FR-006**: The sign-up page MUST state what is stored about the user
  and how to delete it. [NEEDS CLARIFICATION: Q9 — terms, consent, minimum
  age]

**Sign-in, sign-out and sessions**

- **FR-007**: Users MUST be able to sign in with email and password; each
  sign-in creates a session that belongs to one account and one browser
  profile.
- **FR-008**: A session MUST survive reloads and browser restarts until it
  expires or is ended. [NEEDS CLARIFICATION: Q2 — session lifetime; Q3 —
  "remember me"]
- **FR-009**: While signed in, the app MUST show which email this device
  is signed in with; while not signed in, it MUST say so and offer sign-in
  and sign-up.
- **FR-010**: Signing out MUST end this device's session at once, for
  every tab of the browser profile; an ended or expired session MUST be
  refused on every later use.
- **FR-011**: Failed sign-ins and sign-ups MUST be limited to slow down
  password guessing and mass sign-ups, without letting a stranger lock
  the real owner out for longer than the stated limit. [NEEDS
  CLARIFICATION: Q6 — limits]
- **FR-012**: A failed sign-in MUST show the same message whether the
  email is unknown or the password is wrong, and MUST take about the same
  time in both cases.
- **FR-013**: Users SHOULD be able to end their sessions on other devices.
  [NEEDS CLARIFICATION: Q8 — none, "sign out everywhere", or a device list]

**Passwords**

- **FR-014**: Users MUST have a way to regain access after forgetting the
  password, or MUST be told at sign-up, in plain words, that there is
  none. [NEEDS CLARIFICATION: Q5 — reset without a mail service]
- **FR-015**: A signed-in user MUST be able to change the password after
  entering the current one. Changing or resetting the password MUST end
  every other session of the account; the device that made the change
  stays signed in.

**Deletion**

- **FR-016**: A signed-in user MUST be able to delete their account; the
  account, all its sessions and all its synced data MUST be erased at
  once and permanently (`sync/user-data` FR-023), and the email becomes
  free for a new account.
- **FR-017**: Deleting MUST require a confirmation that a passer-by at an
  unlocked device cannot give. [NEEDS CLARIFICATION: Q10 — how]

**What is never stored or shown**

- **FR-018**: The password (and any recovery secret, Q5) MUST NOT be
  stored in a form from which it can be read back, MUST NOT be shown
  after it is typed, sent back by the account service, or written to any
  log.
- **FR-019**: No error, page or response MUST reveal whether an email is
  registered, except the sign-up answer chosen in Q7.
- **FR-020**: A session MUST be usable only by the browser profile it was
  issued to, and MUST NOT be readable by scripts running in the page.
- **FR-021**: The account MUST store only the email, the password in
  unreadable form, the recovery secret if Q5 chooses one, the creation
  time, the last sign-in time and the active sessions — plus the synced
  data of `sync/user-data`. No name, no profile, no tracking.
- **FR-022**: Every account error MUST carry a stable reason the app can
  act on (wrong credentials, too many attempts, session expired, account
  no longer exists, service unavailable) and a message for the user.

### Key Entities _(if the feature involves data)_

- **Account**: one person's key to their synced data — email (unique,
  case-insensitive), password in unreadable form, optional recovery
  secret (Q5), created and last sign-in times. Owns Sessions and one
  Synced Copy (`sync/user-data`).
- **Session**: proof that one browser profile is signed in to one
  Account — created, last used, expires (Q2); ended by sign-out, password
  change or reset, "sign out everywhere" (Q8), expiry or account deletion.
- **Attempt Record**: recent failed sign-ins and sign-ups per email and
  per source, kept only as long as the limits of Q6 need them.

## Success Criteria _(mandatory)_

- **SC-001**: A new user goes from "sign up" to a signed-in device in
  under 30 seconds.
- **SC-002**: Sign-in, sign-up and sign-out each complete within 2 s on a
  typical connection.
- **SC-003**: In 100 % of the acceptance tests, the password never
  appears in stored data, in any response, or in any log line.
- **SC-004**: Failed sign-ins for an unknown email and for a wrong
  password give identical messages and differ in duration by less than
  100 ms on average.
- **SC-005**: After sign-out, password change, reset or deletion, 100 % of
  uses of an ended session are refused.
- **SC-006**: 1 000 password guesses against one account cannot all be
  made within one hour (with the limits of Q6).
- **SC-007**: After account deletion, sign-in with the old credentials
  fails and none of the account's data can be retrieved.
- **SC-008**: Every account form passes an automated accessibility audit
  with no "serious" or "critical" violation and works with the keyboard
  alone.

## Assumptions

- No mail service exists; nothing in this spec may depend on sending an
  email unless Q4 or Q5 choose otherwise.
- One person per account; up to a handful of devices.
- The account service is the reference's own and runs next to the web
  app; the image search never goes through it.
- Traffic to the account service is encrypted in transit when deployed;
  locally it runs on one machine.
- Synced data and its deletion are defined by `sync/user-data`; this spec
  only triggers deletion.

## Out of Scope

- Sign-in with external providers, passkeys, one-time codes by email or
  text message, two-factor authentication.
- Changing the email of an account (it needs verification by mail).
- Roles, administrators, teams, or any account seeing another's data.
- Profiles: names, avatars, preferences.
- Restoring a deleted account.
- Erasing accounts nobody uses (`sync/user-data` FR-025 keeps them).
- Captcha or bot detection beyond the limits of FR-011.

## Open Questions

Each `[NEEDS CLARIFICATION]` above maps to one question. Recommendation in
italics; the owner's answers go to `HANDOFF.md` → Decisions.

- [ ] **Q1 — Password rules.** A: 8–128 characters, any characters, no
      composition rules, the 10 000 most common passwords refused; B:
      12–128 characters, nothing else; C: 8–128 with upper case, lower
      case, digit and symbol required. _Recommended: A — current
      guidance: length and a common-password list beat composition rules._
- [ ] **Q2 — Session lifetime.** A: ends after 30 days without use, no
      upper limit; B: ends after 14 days without use and at most 90 days
      after sign-in; C: ends after 24 hours without use. _Recommended: B —
      a phone used weekly stays signed in; a lost device does not stay
      signed in forever._
- [ ] **Q3 — "Remember me".** A: none — every sign-in lasts as Q2 says;
      B: a checkbox; unchecked, the session ends when the browser closes;
      C: a checkbox; unchecked, the session ends after 24 hours.
      _Recommended: A — fewer choices; shared computers are covered by
      sign-out removing the data (`sync/user-data` FR-021)._
- [ ] **Q4 — Email verification.** A: none — the email is only a sign-in
      name; B: required before sync starts (needs a mail service); C:
      optional; unverified accounts work but cannot reset the password.
      _Recommended: A — no mail service; nothing is ever mailed to it._
- [ ] **Q5 — Forgotten password without mail.** A: no recovery — a
      forgotten password means a new, empty account, said plainly at
      sign-up; B: a recovery code shown once at sign-up (and after each
      use) that sets a new password; C: a development-only outbox where
      the reset link appears to whoever runs the service. _Recommended:
      B — works without infrastructure and is a real, testable flow._
- [ ] **Q6 — Abuse limits.** A: after 5 failed sign-ins for an email,
      that email waits 15 min; B: a growing pause per email (1 s, 2 s,
      4 s … up to 60 s) plus at most 20 failed sign-ins per minute and 5
      sign-ups per hour from one source; C: per-source limits only.
      _Recommended: B — slows guessing without letting a stranger lock the
      owner out._
- [ ] **Q7 — Sign-up with a registered email.** A: say "this email is
      already registered — sign in instead"; B: a generic "could not
      create the account". _Recommended: A — without mail, B only confuses
      real users; guessing emails is slowed by Q6._
- [ ] **Q8 — Other devices' sessions.** A: no control; B: one "sign out
      of all other devices" control; C: a list of devices, each with its
      own sign-out. _Recommended: B — covers a lost phone at a fraction
      of C's cost._
- [ ] **Q9 — Terms and age.** A: nothing; B: a required checkbox
      accepting terms and a privacy note; C: a short privacy note on the
      sign-up page (what is stored, how to delete), no checkbox, no age
      question. _Recommended: C — honest and enough for a reference that
      is not a public service._
- [ ] **Q10 — Confirming deletion.** A: re-enter the password; B: a
      confirmation dialog only; C: the password and typing the email.
      _Recommended: A — proves it is the owner, one field._

## Related

- Plan: [./plan.md](./plan.md) (not yet written)
- ADRs: backend shape and storage — to come (`HANDOFF.md` → Decisions,
  2026-12-03)
- Downstream: [`sync/user-data`](../../sync/user-data/spec.md) (FR-002,
  FR-017, FR-018, FR-021, FR-023, FR-024)
