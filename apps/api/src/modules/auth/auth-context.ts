import type { AccountEntity } from './account.entity.js';
import type { SessionEntity } from './session.entity.js';

/** Who is calling: the signed-in account and the session that proves it. */
export interface AuthContext {
    readonly account: AccountEntity;
    readonly session: SessionEntity;
}

/** A session just started by sign-up or sign-in, with the cookie value to set. */
export interface StartedSession {
    readonly account: AccountEntity;
    readonly cookieValue: string;
}
