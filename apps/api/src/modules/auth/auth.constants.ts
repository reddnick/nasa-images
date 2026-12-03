// Product rules of docs/specs/auth/accounts/spec.md — constants, not env.

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** FR-003: a password is 8 to 128 characters, any characters. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** FR-002: an email is at most 254 characters and looks like an address. */
export const EMAIL_MAX_LENGTH = 254;
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** FR-008: 14 days without use, or 90 days after sign-in, whichever comes first. */
export const SESSION_IDLE_TTL_MS = 14 * DAY_MS;
export const SESSION_MAX_TTL_MS = 90 * DAY_MS;
/** Last use is written at most this often, so reads do not all become writes. */
export const SESSION_TOUCH_INTERVAL_MS = MINUTE_MS;
/** Expired session rows are swept this often. */
export const SESSION_SWEEP_INTERVAL_MS = HOUR_MS;

/** FR-011: after each failed check for an email the next waits 1 s, 2 s, 4 s … at most 60 s. */
export const EMAIL_PAUSE_BASE_MS = SECOND_MS;
export const EMAIL_PAUSE_MAX_MS = 60 * SECOND_MS;
/** FR-011: one hour without a failure resets the pause. */
export const EMAIL_PAUSE_RESET_MS = HOUR_MS;
/** FR-011: per source, at most 20 failed sign-ins a minute and 5 sign-ups an hour. */
export const SOURCE_FAILED_SIGN_INS_LIMIT = 20;
export const SOURCE_FAILED_SIGN_INS_WINDOW_MS = MINUTE_MS;
export const SOURCE_SIGN_UPS_LIMIT = 5;
export const SOURCE_SIGN_UPS_WINDOW_MS = HOUR_MS;

/** FR-024: attempt records are erased no later than one hour after their last attempt. */
export const ATTEMPT_RECORD_TTL_MS = HOUR_MS;
/** How often the limiter sweeps; records go once they are older than TTL minus this. */
export const ATTEMPT_SWEEP_INTERVAL_MS = 10 * SECOND_MS;
