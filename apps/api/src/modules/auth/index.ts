// Public entry of the auth domain — other domains import only from here.
export type { AuthContext } from './auth-context.js';
export { AuthModule } from './auth.module.js';
/** Guarded routes of other domains document the cookie and their three 401s with it. */
export { ApiSessionRequired } from './auth.openapi.js';
/** For foreign keys: synced data references `accounts.id` with ON DELETE CASCADE (FR-016). */
export { accounts } from './auth.tables.js';
export { CurrentSession } from './current-session.decorator.js';
export { PASSWORD_HASH_COST, type ScryptCost } from './passwords/password-hasher.js';
export { sessionCookieName } from './session-cookie.js';
export { SessionGuard } from './session.guard.js';
