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

/** Contexts attached by `SessionGuard`, keyed by the request object — no field added to it. */
const contexts = new WeakMap<object, AuthContext>();

export function attachAuthContext(request: object, context: AuthContext): void {
    contexts.set(request, context);
}

export function authContextOf(request: object): AuthContext | undefined {
    return contexts.get(request);
}
