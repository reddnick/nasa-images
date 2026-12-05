import { BrowserContext, Route } from '@playwright/test';

/**
 * A stateful fake of the account API contract (auth/accounts plan «API
 * contract») on `context.route`, so every tab of one browser context shares
 * it the way tabs of a profile share the session cookie. Deterministic and
 * offline; the real API is exercised by `e2e/live/`.
 */
export interface AccountMock {
    /** Every account request the app made, in order. */
    readonly requests: { readonly method: string; readonly path: string; readonly body: unknown }[];
    /** Requests for one `METHOD /path`. */
    requestsTo(method: string, path: string): number;
    /** An existing account. */
    addAccount(email: string, password: string): void;
    /** This browser profile is signed in to `email` (which must exist). */
    signIn(email: string): void;
    /** The email this profile is signed in with, or `null`. */
    readonly signedInAs: string | null;
    /** Whether an account exists for `email`. */
    hasAccount(email: string): boolean;
    /** The session is refused on its next use with this code (sync FR-017 / FR-024). */
    loseSession(code: 'auth.session-expired' | 'auth.account-deleted'): void;
    /** Every account request fails: `0` aborts the connection, otherwise that status. */
    failAll(status: number | null): void;
    /** Hold every account answer this long. */
    delay(ms: number): void;
    /** The next sign-in or sign-up is limited (FR-011). */
    limitNext(retryAfterSeconds: number): void;
    /** Sign-in and sign-up succeed but the browser "keeps" no session (cookies blocked). */
    blockCookies(): void;
    /** Other sessions of the signed-in account ended by "sign out of all other devices". */
    readonly otherDevicesSignedOut: number;
    /**
     * The session as another route of the same API checks it (the sync mock): the signed-in email, or the
     * code of the `401` that refuses it — a lost session is used up by it, as by any account route.
     */
    authorize(): { readonly email: string } | { readonly code: string };
}

interface StoredAccount {
    readonly id: string;
    readonly email: string;
    password: string;
    readonly createdAt: string;
    lastSignInAt: string;
}

/** A few of the common passwords the API refuses (FR-003). */
const COMMON_PASSWORDS = new Set(['password', 'password1', 'password123', '12345678', '123456789', 'qwertyuiop']);
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalise = (email: string): string => email.trim().toLowerCase();
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export async function mockAccount(context: BrowserContext): Promise<AccountMock> {
    const accounts = new Map<string, StoredAccount>();
    const requests: { method: string; path: string; body: unknown }[] = [];
    let session: string | null = null;
    let lost: 'auth.session-expired' | 'auth.account-deleted' | null = null;
    let failure: number | null = null;
    let delayMs = 0;
    let limit: number | null = null;
    let cookiesBlocked = false;
    let otherDevicesSignedOut = 0;
    let nextId = 1;

    const view = (account: StoredAccount): object => ({
        id: account.id,
        email: account.email,
        createdAt: account.createdAt,
        lastSignInAt: account.lastSignInAt,
    });
    const reply = (route: Route, status: number, body?: object, headers: Record<string, string> = {}): Promise<void> =>
        route.fulfill({
            status,
            headers: { 'cache-control': 'no-store', ...headers },
            ...(body === undefined ? {} : { contentType: 'application/json', body: JSON.stringify(body) }),
        });
    const error = (route: Route, status: number, code: string, details?: unknown, headers = {}): Promise<void> =>
        reply(
            route,
            status,
            { error: { code, message: `mocked ${code}`, ...(details === undefined ? {} : { details }) } },
            headers,
        );
    const create = (email: string, password: string): StoredAccount => {
        const now = new Date().toISOString();
        const account = { id: `acc-${nextId++}`, email: normalise(email), password, createdAt: now, lastSignInAt: now };
        accounts.set(account.email, account);
        return account;
    };
    /** The session's account, or the 401 that refuses it. */
    const current = async (route: Route): Promise<StoredAccount | null> => {
        if (lost) {
            const code = lost;
            lost = null;
            session = null;
            await error(route, 401, code);
            return null;
        }
        const account = session ? accounts.get(session) : undefined;
        if (!account) {
            await error(route, 401, 'auth.not-signed-in');
            return null;
        }
        return account;
    };
    const newPasswordIssue = (password: unknown, path: string): { path: string; message: string } | null => {
        if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
            return { path, message: 'Use 8 to 128 characters.' };
        }
        return null;
    };

    await context.route('**/api/v1/**', async (route: Route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, '');
        const method = request.method();
        const body: unknown = request.postData() ? request.postDataJSON() : null;
        requests.push({ method, path, body });
        const fields = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

        if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
        if (failure === 0) return route.abort('failed').catch(() => undefined);
        if (failure !== null) return error(route, failure, 'internal.error');

        const key = `${method} ${path}`;
        if ((key === 'POST /sessions' || key === 'POST /accounts') && limit !== null) {
            const seconds = limit;
            limit = null;
            return error(
                route,
                429,
                'auth.too-many-attempts',
                { retryAfterSeconds: seconds },
                { 'retry-after': String(seconds) },
            );
        }

        switch (key) {
            case 'GET /accounts/me': {
                if (cookiesBlocked) return error(route, 401, 'auth.not-signed-in');
                const account = await current(route);
                return account ? reply(route, 200, { data: view(account) }) : undefined;
            }
            case 'POST /accounts': {
                const email = typeof fields['email'] === 'string' ? normalise(fields['email']) : '';
                const issues = [
                    ...(EMAIL_SHAPE.test(email) && email.length <= 254 ? [] : [{ path: 'email', message: 'x' }]),
                    ...[newPasswordIssue(fields['password'], 'password')].filter(issue => issue !== null),
                ];
                if (issues.length > 0) return error(route, 422, 'validation.failed', issues);
                const password = String(fields['password']);
                if (COMMON_PASSWORDS.has(password.toLowerCase())) {
                    return error(route, 422, 'auth.password-too-common', [{ path: 'password', message: 'x' }]);
                }
                if (accounts.has(email)) return error(route, 409, 'auth.sign-up-refused');
                const account = create(email, password);
                if (!cookiesBlocked) session = account.email;
                return reply(route, 201, { data: view(account) });
            }
            case 'POST /sessions': {
                const account = accounts.get(normalise(text(fields['email'])));
                if (!account || account.password !== fields['password']) {
                    return error(route, 401, 'auth.invalid-credentials');
                }
                account.lastSignInAt = new Date().toISOString();
                if (!cookiesBlocked) session = account.email;
                lost = null;
                return reply(route, 201, { data: view(account) });
            }
            case 'DELETE /sessions/current':
                session = null;
                lost = null;
                return reply(route, 204);
            case 'DELETE /sessions/others': {
                if (!(await current(route))) return;
                otherDevicesSignedOut++;
                return reply(route, 204);
            }
            case 'PUT /accounts/me/password': {
                const account = await current(route);
                if (!account) return;
                const issue = newPasswordIssue(fields['newPassword'], 'newPassword');
                if (issue) return error(route, 422, 'validation.failed', [issue]);
                if (COMMON_PASSWORDS.has(String(fields['newPassword']).toLowerCase())) {
                    return error(route, 422, 'auth.password-too-common', [{ path: 'newPassword', message: 'x' }]);
                }
                if (fields['currentPassword'] !== account.password) return error(route, 403, 'auth.wrong-password');
                account.password = String(fields['newPassword']);
                otherDevicesSignedOut++;
                return reply(route, 204);
            }
            case 'DELETE /accounts/me': {
                const account = await current(route);
                if (!account) return;
                if (fields['confirmation'] === 'password' && fields['password'] !== account.password) {
                    return error(route, 403, 'auth.wrong-password');
                }
                if (fields['confirmation'] === 'email' && normalise(text(fields['email'])) !== account.email) {
                    return error(route, 403, 'auth.email-mismatch');
                }
                accounts.delete(account.email);
                session = null;
                return reply(route, 204);
            }
            default:
                return error(route, 404, 'http.not-found');
        }
    });

    return {
        requests,
        requestsTo: (method, path) => requests.filter(r => r.method === method && r.path === path).length,
        addAccount: (email, password) => void create(email, password),
        signIn: email => {
            if (!accounts.has(normalise(email))) throw new Error(`no account ${email}`);
            session = normalise(email);
        },
        get signedInAs() {
            return session;
        },
        hasAccount: email => accounts.has(normalise(email)),
        loseSession: code => {
            lost = code;
            if (code === 'auth.account-deleted' && session) accounts.delete(session);
        },
        failAll: status => {
            failure = status;
        },
        delay: ms => {
            delayMs = ms;
        },
        limitNext: seconds => {
            limit = seconds;
        },
        blockCookies: () => {
            cookiesBlocked = true;
        },
        get otherDevicesSignedOut() {
            return otherDevicesSignedOut;
        },
        authorize: () => {
            if (lost) {
                const code = lost;
                lost = null;
                session = null;
                return { code };
            }
            return session && accounts.has(session) ? { email: session } : { code: 'auth.not-signed-in' };
        },
    };
}
