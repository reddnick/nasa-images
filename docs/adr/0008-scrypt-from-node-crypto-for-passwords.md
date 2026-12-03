---
id: ADR-0008
title: scrypt from node:crypto for passwords
status: Accepted
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0008: scrypt From node:crypto for Passwords

## Context

`auth/accounts` FR-018 requires that a password is never stored "in a form
from which it can be read back", and FR-011/SC-006 assume each check is
slow enough that online guessing is the bottleneck. A password hash must
therefore be a deliberately slow, salted, memory-hard function. The
candidates in 2026 are argon2id (OWASP's first choice), scrypt and bcrypt.
Checked on 2026-12-03 against Node 24.18.0: `crypto.scrypt` has been stable
since Node 10.5; `crypto.argon2` exists since Node 24.7.0 at "Stability: 1.2
— Release candidate" and does not exist on the Node 22 line that the root
`engines` (`>=22.22.0`) allows. The npm `argon2` package and
`@node-rs/argon2` are native modules.

## Decision

Passwords are hashed with scrypt from `node:crypto` at OWASP's minimum cost
(N = 2^17, r = 8, p = 1, 128 MiB, a 16-byte random salt, a 64-byte key),
stored as a self-describing string `scrypt$<N>$<r>$<p>$<salt>$<hash>`
(base64url) and compared with `crypto.timingSafeEqual`.

The parameters live in the stored string, so raising the cost later needs
no migration: a successful sign-in with an older cost rehashes the
password. A sign-in for an unknown email still runs one scrypt against a
fixed dummy hash, so both failures take the same time (FR-012, SC-004).
The cost is a constant, not an env variable; tests inject a cheaper cost
through the `PASSWORD_HASH_COST` provider so that suites stay fast.

## Consequences

- ✅ No dependency at all — nothing to build, audit or upgrade; works on
  every Node version `engines` allows.
- ✅ Memory-hard: each guess costs 128 MiB, which is what makes GPU and
  ASIC guessing expensive.
- ⚠️ About 190 ms of CPU per check on the development machine (measured
  on Node 24.18.0). Node runs scrypt on the libuv thread pool (4 threads
  by default), so at most four checks run at once; more sign-ins queue.
  Acceptable for a handful of devices per account; rate limits (FR-011)
  bound the abuse.
- ⚠️ 128 MiB per concurrent check: four at once need about 512 MiB of
  headroom. A small container must budget for it.
- 💸 scrypt is OWASP's second choice after argon2id; when Node 22 leaves
  `engines` and `crypto.argon2` is stable, switching is a new prefix in
  the stored string plus rehash-on-sign-in — this ADR is then superseded.

## Alternatives considered

- **argon2id through `crypto.argon2` (Node ≥ 24.7)** — rejected for now:
  a release candidate, absent on Node 22, which `engines` allows.
- **argon2id through the `argon2` or `@node-rs/argon2` package** —
  rejected: a second native dependency (prebuilt-binary download or a C
  toolchain on install, a release needed for every Node ABI) for a
  security margin over scrypt that this reference does not need.
- **bcrypt** — rejected: not memory-hard, silently truncates passwords at
  72 bytes (FR-003 allows 128 characters), and is native as well.
- **PBKDF2** — rejected: not memory-hard; OWASP requires 600 000
  iterations of SHA-256 to match, and GPUs still parallelise it well.

## Referenced by

- [`docs/specs/auth/accounts/plan.md`](../specs/auth/accounts/plan.md)
- [`docs/specs/auth/accounts/spec.md`](../specs/auth/accounts/spec.md) (Related)
