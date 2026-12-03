// Public entry of the auth domain — other domains import only from here.
export type { AuthContext } from './auth-context.js';
export { AuthModule } from './auth.module.js';
/** For foreign keys: synced data references `accounts.id` with ON DELETE CASCADE (FR-016). */
export { accounts } from './auth.tables.js';
export { CurrentSession } from './current-session.decorator.js';
export { PASSWORD_HASH_COST, type ScryptCost } from './passwords/password-hasher.js';
export { sessionCookieName } from './session-cookie.js';
export { SessionGuard } from './session.guard.js';
