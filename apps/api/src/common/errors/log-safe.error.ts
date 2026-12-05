/**
 * An error whose message states code facts only — a table name, a broken
 * invariant — and never user data, so the global filter may log it whole.
 * Driver and library errors are not: their messages embed query parameters
 * (auth/accounts FR-024), so the filter logs them by class, code and frames.
 */
export class LogSafeError extends Error {}
