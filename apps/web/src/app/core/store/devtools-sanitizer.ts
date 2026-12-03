import { Action } from '@ngrx/store';

export const REDACTED = '[redacted]';

/** Every field name that carries a password in an action (auth/accounts plan «Passwords in actions»). */
const SECRET_KEYS: ReadonlySet<string> = new Set(['password', 'currentPassword', 'newPassword']);

/**
 * `provideStoreDevtools({ actionSanitizer })` (FR-018): a submitted form's
 * action carries the password to its effect, and the devtools extension
 * may connect even with `logOnly` in production — so every password field,
 * at any depth, reaches it as `'[redacted]'`. The action itself is never
 * mutated; an action without secrets is returned as it is.
 */
export function redactSecrets(action: Action, _id: number): Action {
    if (!containsSecret(action)) return action;
    return { ...redactObject(action), type: action.type };
}

function containsSecret(value: unknown): boolean {
    if (Array.isArray(value)) return value.some(containsSecret);
    if (typeof value !== 'object' || value === null) return false;
    return Object.entries(value).some(([key, inner]) => SECRET_KEYS.has(key) || containsSecret(inner));
}

function redactObject(value: object): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, SECRET_KEYS.has(key) ? REDACTED : redactValue(inner)]),
    );
}

function redactValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(redactValue);
    if (typeof value === 'object' && value !== null) return redactObject(value);
    return value;
}
