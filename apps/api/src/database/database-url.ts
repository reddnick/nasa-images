import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `DATABASE_URL` forms (ADR-0014): `:memory:` and `file:…` locally, `libsql://…`
 * (Turso) or another remote scheme over the network. No driver import here, so
 * the environment schema can use it.
 */

/** The in-memory database: one connection, gone when it closes. Tests only. */
export const IN_MEMORY = ':memory:';

/** URL schemes of a database reached over the network (Turso, `sqld`). */
const REMOTE_SCHEMES = new Set(['libsql:', 'http:', 'https:', 'ws:', 'wss:']);

/** True for a database reached over the network, which needs an auth token in production. */
export function isRemoteDatabaseUrl(url: string): boolean {
    return REMOTE_SCHEMES.has(schemeOf(url));
}

/** True for a URL `@libsql/client` can open: `:memory:`, `file:…` or a remote scheme. */
export function isDatabaseUrl(url: string): boolean {
    return url === IN_MEMORY || schemeOf(url) === 'file:' || isRemoteDatabaseUrl(url);
}

function schemeOf(url: string): string {
    const match = /^([a-z][a-z0-9+.-]*):/i.exec(url);
    return match?.[1] === undefined ? '' : `${match[1].toLowerCase()}:`;
}

/**
 * The file a `file:` URL names (`file:data/api.sqlite` is relative to the
 * working directory, `file:///var/lib/api.sqlite` absolute); `null` for an
 * in-memory or remote database.
 */
export function localPathOf(url: string): string | null {
    if (schemeOf(url) !== 'file:') return null;
    const path = url.slice('file:'.length).split('?')[0] ?? '';
    if (path === IN_MEMORY || path === '') return null;
    return path.startsWith('//') ? fileURLToPath(url.split('?')[0] ?? url) : resolve(path);
}
