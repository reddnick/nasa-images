// A small model of how Netlify answers a path from a publish folder, its redirects (netlify.toml)
// and `_headers` — the subset this repository uses — so the rules can be checked against a
// real build without a Netlify account (`check-netlify.mjs`, `netlify-files.spec.mjs`).
//
// Modelled, from Netlify's documentation of redirects and headers:
// - a request for an existing file (or a folder's index.html) is served as it is, unless a
//   forced rule (`200!`) matches first ("shadowing");
// - rules are read top to bottom and the first match wins; a pattern is an exact path or
//   ends in `/*`, which matches the folder and anything below it;
// - a 200 rule to a path rewrites (the URL stays), to an absolute URL proxies; a 404 rule
//   serves its target with status 404; with no rule, a missing file is Netlify's own 404;
// - every `_headers` rule whose path matches adds its headers; the same header from two
//   rules is joined with ", ".
// Not modelled: placeholders other than `:splat`, query and country conditions, Netlify's
// own trailing-slash redirects (the forced page rules make them moot).

/**
 * The `[[redirects]]` tables of a netlify.toml → `{ from, to, status, force, signed }`, in order. A
 * subset of TOML, enough for that file: `key = "string" | integer | true | false`, comments, other
 * tables skipped. Anything else in a redirect is an error, so a typo cannot pass unnoticed.
 */
export function parseTomlRedirects(text) {
    const rules = [];
    let current = null;
    for (const [index, raw] of text.split('\n').entries()) {
        const line = raw.replace(/\s+#.*$/, '').trim();
        if (line === '' || line.startsWith('#')) continue;
        if (line.startsWith('[')) {
            current = line === '[[redirects]]' ? { force: false } : null;
            if (current !== null) rules.push(current);
            continue;
        }
        if (current === null) continue;
        const match = /^([A-Za-z_]+)\s*=\s*(?:"([^"]*)"|(\d+)|(true|false))$/.exec(line);
        if (match === null) throw new Error(`netlify.toml:${index + 1}: cannot read this redirect line: ${raw}`);
        const [, key, text_, number, bool] = match;
        current[key] = text_ ?? (number !== undefined ? Number.parseInt(number, 10) : bool === 'true');
    }
    for (const rule of rules) {
        if (typeof rule.from !== 'string' || typeof rule.to !== 'string' || typeof rule.status !== 'number') {
            throw new Error(`netlify.toml: a redirect needs from, to and status: ${JSON.stringify(rule)}`);
        }
    }
    return rules;
}

/** `_headers` → `{ path, headers }[]`. */
export function parseHeaders(text) {
    const rules = [];
    for (const raw of text.split('\n')) {
        if (raw.trim() === '' || raw.trim().startsWith('#')) continue;
        if (!/^\s/.test(raw)) {
            rules.push({ path: raw.trim(), headers: {} });
            continue;
        }
        const rule = rules.at(-1);
        const colon = raw.indexOf(':');
        if (rule === undefined || colon < 0) throw new Error(`bad header line: ${raw}`);
        rule.headers[raw.slice(0, colon).trim().toLowerCase()] = raw.slice(colon + 1).trim();
    }
    return rules;
}

/** The splat a pattern captures from `path`, or `null` when it does not match. */
function matchPattern(pattern, path) {
    if (!pattern.endsWith('/*')) return pattern === path ? '' : null;
    const base = pattern.slice(0, -2);
    if (path === base || path === `${base}/`) return '';
    return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null;
}

/** The file a static request for `path` finds: itself, or its folder's index.html. */
function staticFile(files, path) {
    if (files.has(path)) return path;
    const index = `${path.replace(/\/$/, '')}/index.html`;
    return files.has(index) ? index : null;
}

/**
 * How Netlify answers `path`: `{ status, file }` for a file from the build, `{ status, proxy }`
 * for a proxied URL, `{ status: 404, file: null }` for its own not-found page.
 */
export function resolvePath(path, { files, redirects }) {
    const found = staticFile(files, path);
    for (const rule of redirects) {
        if (found !== null && !rule.force) continue;
        const splat = matchPattern(rule.from, path);
        if (splat === null) continue;
        const target = rule.to.replace(':splat', splat);
        if (/^https?:\/\//.test(target)) return { status: rule.status, proxy: target };
        return { status: rule.status, file: staticFile(files, target) };
    }
    return found === null ? { status: 404, file: null } : { status: 200, file: found };
}

/** The headers `_headers` adds to `path`, lower-case names; repeated ones joined with ", ". */
export function headersForPath(path, rules) {
    const headers = {};
    for (const rule of rules) {
        if (matchPattern(rule.path, path) === null) continue;
        for (const [name, value] of Object.entries(rule.headers)) {
            headers[name] = headers[name] === undefined ? value : `${headers[name]}, ${value}`;
        }
    }
    return headers;
}
