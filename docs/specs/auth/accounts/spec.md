---
title: Accounts
domain: auth
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-07
plan: ./plan.md
related-adrs: [ADR-0006, ADR-0007, ADR-0008]
supersedes: null
---

# Feature Specification: Accounts

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).
>
> **Serves:** [`sync/user-data`](../../sync/user-data/spec.md) — this spec
> provides exactly what sync needs (FR-002, FR-017, FR-018, FR-021,
> FR-023, FR-024 there) and nothing more. No mail service exists, so no
> email is ever sent. The privacy policy text is
> [`privacy-policy.md`](./privacy-policy.md).

## User Scenarios & Testing _(mandatory)_

The user is the person who already searches and draws without an account
and now wants their phrases and polygons on another device. An account is
only a key to their synced data: it holds an email, a password and the
sessions of the devices signed in to it. Nothing in the app requires it.

### User Story 1 — Create an account (Priority: P1)

The user opens "sign up", reads that signing up means accepting the
privacy policy and that a forgotten password cannot be recovered, enters
an email and a password, and is signed in on this device straight away;
sync starts (`sync/user-data` FR-005).

**Why this priority:** without an account there is nothing to sync to.

**Independent Test:** sign up with a new email and a valid password; the
app shows that this device is signed in with that email; reload; it is
still signed in.

**Acceptance Scenarios:**

1. **Given** the email is not registered, **When** the user signs up with
   a password that meets the rules, **Then** the account is created and
   this device is signed in to it.
2. **Given** the password is shorter than 8 or longer than 128 characters,
   or is a common password (FR-003), **When** the user
   submits, **Then** nothing is created and the message names the rule
   that failed (FR-003).
3. **Given** the email is already registered, **When** the user signs up
   with it, **Then** no account is created or changed and the user sees
   the same generic message as for any other refused sign-up, which never
   says the email is registered (FR-004).
4. **Given** "Ann@Example.com " was registered, **When** someone signs up
   with "ann@example.com", **Then** it counts as the same email (FR-002).
5. **Given** the sign-up form is shown, **When** the user reads it,
   **Then** it links to the privacy policy, says that signing up means
   accepting it, and says that a forgotten password cannot be recovered
   (FR-006, FR-014); there is no checkbox.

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
5. **Given** the user is signed in on three devices, **When** they choose
   "sign out of all other devices" on one, **Then** that device stays
   signed in and the other two are refused on their next contact (FR-013).

---

### User Story 3 — Stay signed in, and expire safely (Priority: P2)

The user does not want to sign in every day; they also expect a device
they stopped using to stop being signed in.

**Why this priority:** sync is only useful if the session outlives a
reload; a session that never ends is a risk on a lost device.

**Independent Test:** sign in, reload, restart the browser — still signed
in; leave the session unused for 14 days, or let 90 days pass since
sign-in — the app asks to sign in again and keeps the device's data and
waiting changes (`sync/user-data` FR-017).

**Acceptance Scenarios:**

1. **Given** the device is signed in, **When** the page is reloaded or the
   browser restarted, **Then** it is still signed in, as long as the
   session has not expired (FR-008).
2. **Given** the session was not used for 14 days, or was created 90 days
   ago however often it was used, **When** the app next talks to the
   account, **Then** the session is refused, the user is asked to sign in
   again and nothing on the device is lost.
3. **Given** the user signs in again with the same account after expiry,
   **When** sign-in succeeds, **Then** sync resumes with the waiting
   changes.

---

### User Story 4 — Forgotten password (Priority: P2) _(changed 2026-12-03)_

There is no password recovery. The user who forgets their password learns
this before signing up, and afterwards learns exactly what they can and
cannot do. A device that is still signed in is the one way out: from it
the user can delete the account without the password, by typing the
account's email.

**Why this priority:** without a stated rule a forgotten password
silently strands the user's synced data.

**Independent Test:** the sign-up form and the sign-in form both state
that a forgotten password cannot be recovered and what follows from it;
no control recovers or resets a password. On a signed-in device, "forgot
your password?" next to the deletion's password field deletes the account
once the account's email is typed; the device is signed out and keeps its
history and polygons.

**Acceptance Scenarios:**

1. **Given** the sign-in form is shown, **When** the user looks for help
   with a forgotten password, **Then** a short note says it cannot be
   recovered, that their history and polygons on this device keep working
   without an account, that a device still signed in can delete the
   account, and that they can otherwise create a new account with a
   different email (FR-014).
2. **Given** the user has forgotten the password and the account was not
   deleted, **When** they try to sign up again with the same email,
   **Then** they get the generic refusal of FR-004; the old account stays
   (FR-014).
3. **Given** this device is still signed in and the user has forgotten the
   password, **When** they choose "forgot your password?" while deleting
   the account and type the account's email, **Then** the account, its
   sessions and its synced data are erased at once, this device is signed
   out and keeps its history and polygons as data without an account, and
   the email is free for a new account (FR-016, FR-017).
4. **Given** the email typed there is not the account's email (compared as
   in FR-002), **When** they confirm, **Then** nothing is deleted and the
   message says the email does not match; the attempt does not count
   toward the limits of FR-011 (FR-017).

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
   **Then** nothing changes, and the attempt counts as a failed sign-in
   for the limits of FR-011.

---

### User Story 6 — Delete the account (Priority: P3)

The user wants to leave. They enter their password once more and the
account and all its synced data are gone at once and for good
(`sync/user-data` FR-023).

**Why this priority:** required for trust and privacy; exercised rarely.

**Independent Test:** delete the account on device A; A is signed out
with an empty history; B is told on its next contact that the account no
longer exists; signing in with the old email and password fails; signing
up with the same email creates a new, empty account.

**Acceptance Scenarios:**

1. **Given** the user is signed in, **When** they choose "delete account"
   and enter the correct password, **Then** the account, its sessions and
   its synced data are erased at once and this device is signed out
   (FR-016, FR-017).
2. **Given** the password entered is wrong, **When** they confirm,
   **Then** nothing is deleted and the attempt counts as a failed sign-in
   for the limits of FR-011.
3. **Given** the account was deleted, **When** any device uses one of its
   sessions, **Then** the request is refused as "account no longer exists"
   (`sync/user-data` FR-024).
4. **Given** the account was deleted, **When** someone signs up with the
   same email, **Then** a new, empty account is created.

---

### Edge Cases

- **Email typed with capitals or surrounding spaces** → treated as the
  same email as its trimmed, lower-case form (FR-002).
- **A password with leading or trailing spaces** → kept exactly as typed;
  it is the user's secret, not to be "cleaned".
- **A password longer than 128 characters** → refused with the rule's
  message, never silently cut.
- **Many failed sign-ins for one email** → each next attempt for that
  email waits 1 s, 2 s, 4 s … up to 60 s; the message says when to try
  again; the real owner is never locked out for more than 60 s at a time
  (FR-011).
- **Forgotten password** → no recovery (FR-014). The consequences, stated
  on the sign-up and sign-in forms and in the privacy policy:
  - the history and polygons on the device keep working without an
    account; the device stays signed in until its session expires (at
    most 90 days) but cannot change the password, which asks for the
    current one;
  - while a device is still signed in, the user can delete the account
    from it by typing the account's email (FR-017); that device keeps its
    history and polygons as data without an account, and the email is
    free again (changed 2026-12-03);
  - once no device is signed in, the account cannot be deleted by the
    user, and the operator cannot delete it on request either, because
    nothing proves who owns it; it stays, unused, with its synced data
    (`sync/user-data` FR-025);
  - signing up again with an email whose account was not deleted is
    refused (FR-004), so starting over needs a different email; the
    device's own data joins the new account on its first sign-in
    (`sync/user-data` FR-005).
- **Someone else uses a device left signed in** → they can delete the
  account by typing the email the app shows (FR-009, FR-017), as they can
  already read and change its synced data. Signing out of shared devices
  and "sign out of all other devices" (FR-013) are the protection
  (changed 2026-12-03).
- **Signing up with a registered email** → the generic refusal. Because a
  successful sign-up signs the user in, a refusal still hints that the
  email may be registered. Only the general limit on requests per source
  (FR-011) slows down testing many emails this way; sign-ups have no
  limit of their own (changed 2026-12-04).
- **Signing out in one tab** → every tab of the same browser profile
  shows "not signed in" without a reload.
- **Signing in as a different account on a device that still holds
  another account's data** → handled by `sync/user-data` FR-018.
- **The account service is starting up after a pause** (it can take
  about a minute on the hosting in use) → the first check gives up and the
  account reads "unavailable"; the app keeps asking every 15 seconds while
  online and shows the account as soon as the service answers (FR-025,
  added 2026-12-07). Search and the device's data work meanwhile.
- **The account is deleted while another device is offline** → that
  device learns it on reconnect (`sync/user-data` FR-024).
- **The browser refuses to keep the session** (cookies blocked for the
  site) _(changed 2026-12-04)_ → signing in fails: the device stays not
  signed in and the user is told to allow cookies for this site and try
  again; the rest of the app keeps working without an account. If this
  happens on sign-up, the account was created: the user is told that the
  account now exists and to allow cookies and sign in, with a way to the
  sign-in form — not left on the sign-up form, which would refuse the
  same email again (changed 2026-12-04).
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
- **FR-003** _(changed 2026-12-06)_: A password MUST be 8 to 128
  characters long, any characters allowed, with no rules about character
  kinds; a common password, compared without regard to letter case, MUST
  be refused. "Common" means it appears in either of two published lists:
  the 100 000 passwords seen most often in data breaches, published by the
  UK National Cyber Security Centre from Have I Been Pwned's Pwned
  Passwords, or the 10 000 most common passwords of SecLists — together
  about 47 000 passwords long enough to be allowed at all. A password
  typed in Cyrillic is common when the same keys on a Latin keyboard give a
  common password. The form MUST name the rule that failed.
- **FR-004**: Signing up with a registered email MUST NOT create an
  account or change the existing one, and MUST end with the same generic
  message as every other refused sign-up that is not about the password
  rules; the message MUST NOT say or imply that the email is registered.
- **FR-005**: No email confirmation is required: the email is only a
  sign-in name, and the app MUST NOT send any email.
- **FR-006**: The sign-up form MUST link to the privacy policy (FR-023)
  and say, next to the submit control, that creating the account means
  accepting it. There MUST NOT be a separate consent checkbox.

**Sign-in, sign-out and sessions**

- **FR-007**: Users MUST be able to sign in with email and password; each
  sign-in creates a session that belongs to one account and one browser
  profile.
- **FR-008**: A session MUST survive reloads and browser restarts, and
  MUST expire after 14 days without use or 90 days after sign-in,
  whichever comes first. There is no "remember me" choice: every sign-in
  follows this rule.
- **FR-009**: While signed in, the app MUST show which email this device
  is signed in with; while not signed in, it MUST say so and offer sign-in
  and sign-up.
- **FR-010**: Signing out MUST end this device's session at once, for
  every tab of the browser profile; an ended or expired session MUST be
  refused on every later use. The other tabs MUST say what happened as the
  tab that found it out does: "You were signed out in another tab." only
  after a sign-out in another tab; a session that expired or was ended from
  another device reads "Your session ended. Sign in again." in every tab
  (changed 2026-12-05); an account deleted in another tab reads "Your
  account is deleted. This device is signed out." in every tab, while what
  happens to the device's synced data is decided by the deleting tab alone
  (FR-016, changed 2026-12-05).
- **FR-011** _(changed 2026-12-04)_: Failed attempts MUST be limited:
  after each failed password check for an email (sign-in, password
  change, deletion), the next check for that email MUST wait twice as
  long as the previous wait — 1 s, 2 s, 4 s … at most 60 s — until a
  successful sign-in, or one hour without a failure, resets it. One email
  is checked once at a time: while a password check for an email is in
  progress, another check for the same email MUST be refused with "try
  again in 1 s", so parallel guesses cannot multiply the checks (SC-006).
  In addition, one source MUST NOT make more than 20 failed sign-ins per
  minute, and _(changed 2026-12-04)_ one source MUST NOT make more than a
  set number of requests per minute to the account service, whatever they
  are (about 120); sign-ups have no limit of their own. A limited request
  MUST say when to try again.
- **FR-012**: A failed sign-in MUST show the same message whether the
  email is unknown or the password is wrong, and MUST take about the same
  time in both cases.
- **FR-013**: A signed-in user MUST be able to "sign out of all other
  devices": every session of the account except this device's MUST end at
  once.

**Passwords**

- **FR-014** _(changed 2026-12-03)_: There MUST be no password recovery.
  The sign-up form and the sign-in form MUST say plainly that a forgotten
  password cannot be recovered; that the account and its synced data can
  then be deleted only from a device that is still signed in (FR-017) and
  otherwise can neither be reached nor deleted; and that a new account
  needs a different email unless the old account was deleted.
- **FR-015**: A signed-in user MUST be able to change the password after
  entering the current one; the new password follows FR-003. Changing the
  password MUST end every other session of the account; the device that
  made the change stays signed in.

**Deletion**

- **FR-016** _(changed 2026-12-03)_: A signed-in user MUST be able to
  delete their account; the account, all its sessions and all its synced
  data MUST be erased at once and permanently (`sync/user-data` FR-023),
  and the email becomes free for a new account. The device that deleted
  it is signed out: after a deletion confirmed with the password it is
  left without the account's data, as on sign-out (`sync/user-data`
  FR-021); after a deletion confirmed with the email (FR-017) it keeps its
  history and polygons as data without an account.
- **FR-017** _(changed 2026-12-03)_: Deleting MUST ask for the account's
  password again; a wrong password deletes nothing and counts toward
  FR-011. A user who has forgotten the password MUST be able, from a
  device still signed in to the account, to delete it instead by typing
  the account's email, compared as in FR-002; this way is offered as
  "forgot your password?" next to the deletion's password field, and the
  ordinary deletion keeps asking for the password. An email that does not
  match deletes nothing and does not count toward FR-011.

**Privacy: what is stored, shown and published**

- **FR-018**: The password MUST NOT be stored in a form from which it can
  be read back, MUST NOT be shown after it is typed, MUST NOT be sent back
  by the account service, and MUST NOT be written to any log.
- **FR-019**: No error, page or response MUST say whether an email is
  registered — not sign-in, not sign-up, not any limit message.
- **FR-020** _(changed 2026-12-04)_: A session MUST NOT be readable by
  scripts running in the page, MUST NOT be sent along with requests that
  other sites make to the account service, and MUST travel only over a
  secure connection. Another site MUST NOT be able to sign the device out
  _(changed 2026-12-04)_: a request that carries no session leaves the
  device's signed-in state as it is; only a session the service refuses
  is dropped from the device.
- **FR-021**: The account MUST store only the email, the password in
  unreadable form, the creation time, the last sign-in time and the
  active sessions (each with its creation, last use and expiry times) —
  plus the synced data of `sync/user-data`. No name, no profile, no
  tracking.
- **FR-022** _(changed 2026-12-03)_: Every account error MUST carry a
  stable reason the app can act on (wrong credentials, too many attempts,
  session expired, account no longer exists, service unavailable, sign-up
  refused, confirmation email does not match) and a message for the user.
- **FR-023**: The app MUST offer a privacy policy page, readable without an
  account and reachable from the sign-up form and from the account area.
  It MUST state plainly: what is stored (FR-021, the synced history and
  polygons, and the records of FR-024); why; for how long (until the
  account is deleted; unused accounts are kept); that nothing is shared
  with third parties, and there are no analytics and no ads; that
  searches go from the browser straight to the image library; how to
  delete everything (account deletion, immediate, FR-016, also without
  the password from a device still signed in, FR-017 — changed
  2026-12-03); what a forgotten password means (FR-014); and how to
  contact the operator. Its
  content MUST match these requirements; a change to them changes the
  policy in the same step.
- **FR-024** _(changed 2026-12-04)_: Records kept for the limits of FR-011
  — the email or the source of failed password checks with their times,
  and a count of each source's requests in the current minute — MUST be
  held only in the service's memory; the first MUST be erased no later
  than one hour after the last attempt they record, the second once its
  minute is over. Logs of the
  account service MUST NOT contain passwords, sessions, emails or synced
  data.
- **FR-025** _(added 2026-12-07)_: When the app could not learn who is
  signed in because the account service did not answer (the account reads
  "unavailable"), it MUST ask again on its own every 15 seconds while the
  device is online, until an answer arrives; it MUST NOT ask while offline.
  These repeated checks MUST be silent: the account area keeps saying
  "unavailable" until an answer arrives, and only then changes. A service
  that is starting up after a pause (up to about a minute) is thereby
  picked up without a reload.

### Key Entities _(if the feature involves data)_

- **Account**: one person's key to their synced data — email (unique,
  case-insensitive), password in unreadable form, created and last
  sign-in times. Owns Sessions and one Synced Copy (`sync/user-data`).
- **Session**: proof that one browser profile is signed in to one
  Account — created, last used, expires (14 days unused, 90 days at most);
  ended by sign-out, "sign out of all other devices", a password change,
  expiry or account deletion.
- **Attempt Record** _(changed 2026-12-04)_: recent failed password
  checks per email and failed sign-ins per source, held in memory at most
  one hour after the last attempt; and a count of each source's requests
  in the current minute, held in memory until that minute is over — only
  to enforce FR-011 (FR-024).
- **Privacy Policy**: the published description of what the service
  stores and why ([`privacy-policy.md`](./privacy-policy.md)); accepted
  by signing up.

## Success Criteria _(mandatory)_

- **SC-001**: A new user goes from "sign up" to a signed-in device in
  under 30 seconds.
- **SC-002**: Sign-in, sign-up and sign-out each complete within 2 s on a
  typical connection, when no limit of FR-011 applies.
- **SC-003**: In 100 % of the acceptance tests, the password never
  appears in stored data, in any response, or in any log line.
- **SC-004**: Failed sign-ins for an unknown email and for a wrong
  password give identical messages and differ in duration by less than
  100 ms on average; a sign-up refused for a registered email gives the
  same message as any other non-password refusal.
- **SC-005**: After sign-out, "sign out of all other devices", a password
  change, expiry or deletion, 100 % of uses of an ended session are
  refused.
- **SC-006**: No more than 70 password guesses against one account can be
  checked in one hour.
- **SC-007**: After account deletion, sign-in with the old credentials
  fails and none of the account's data can be retrieved.
- **SC-008**: Every account form and the privacy policy page pass an
  automated accessibility audit with no "serious" or "critical" violation
  and work with the keyboard alone.
- **SC-009**: Every statement of the privacy policy is traceable to an FR
  here or in `sync/user-data`, and no stored item is missing from it.

## Assumptions

- No mail service exists and none is planned for tier 2.
- One person per account; up to a handful of devices.
- The account service is the reference's own and runs next to the web
  app; the image search never goes through it.
- Traffic to the account service is encrypted in transit when deployed;
  locally it runs on one machine.
- A session is a bearer secret _(added 2026-12-04, from FR-020)_: whoever
  obtains its value — malware on the device, a copied browser profile —
  can use it from another client until it ends. FR-020 keeps it from page
  scripts, other sites and plain connections; ending sessions (FR-010,
  FR-013, FR-015) and their expiry (FR-008) limit what a stolen value is
  worth.
- Synced data and its deletion are defined by `sync/user-data`; this spec
  only triggers deletion.
- The privacy policy is a factual description written for this reference
  project, not legal advice; the operator's contact is filled in by
  whoever deploys it.

## Out of Scope

- Password recovery of any kind (owner, 2026-12-03).
- Sign-in with external providers, passkeys, one-time codes by email or
  text message, two-factor authentication.
- Email verification and changing the email of an account.
- Roles, administrators, teams, or any account seeing another's data.
- Profiles: names, avatars, preferences.
- A list of signed-in devices with per-device sign-out (FR-013 offers
  only "all other devices").
- Restoring a deleted account; deleting an account without its password
  on request to the operator or from a device that is not signed in
  (changed 2026-12-03).
- Erasing accounts nobody uses (`sync/user-data` FR-025 keeps them).
- Captcha or bot detection beyond the limits of FR-011.
- Age checks, terms of service, or a consent checkbox.

## Open Questions

None. The owner answered all ten on 2026-12-03 — `HANDOFF.md` →
Decisions.

## Related

- Plan: [./plan.md](./plan.md) (API half; the web half is to come)
- Privacy policy: [./privacy-policy.md](./privacy-policy.md)
- ADRs: [ADR-0006](../../../adr/0006-sqlite-through-drizzle-on-better-sqlite3.md)
  storage, [ADR-0007](../../../adr/0007-opaque-session-cookie-over-jwt.md)
  sessions, [ADR-0008](../../../adr/0008-scrypt-from-node-crypto-for-passwords.md)
  password hashing; the backend shape (option A) — to come
- Downstream: [`sync/user-data`](../../sync/user-data/spec.md) (FR-002,
  FR-017, FR-018, FR-021, FR-023, FR-024)
