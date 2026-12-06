// A small model of how Netlify answers a path from a publish folder and its `_redirects` and
// `_headers` — the subset `netlify-files.mjs` writes — so the rules can be checked against a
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

/** `_redirects` lines → `{ from, to, status, force }`; comments and blank lines skipped. */
export function parseRedirects(text) {
    return text
        .split('\n')
        .map(line => line.trim())
        .filter(line => line !== '' && !line.startsWith('#'))
        .map(line => {
            const [from, to, code] = line.split(/\s+/);
            if (from === undefined || to === undefined || code === undefined) throw new Error(`bad rule: ${line}`);
            return { from, to, status: Number.parseInt(code, 10), force: code.endsWith('!') };
        });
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
