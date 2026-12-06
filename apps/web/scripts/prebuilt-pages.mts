/**
 * platform/prerender: pure checks of the HTML the build delivers. Each
 * returns the problems it found, as sentences; an empty list means the page
 * is as the spec asks. `check-prebuilt-pages.mts` runs them on
 * `dist/web/browser` at the end of `pnpm build` and fails the build on any.
 *
 * They read the HTML as text on purpose: the build has no DOM, and every
 * thing checked here is a literal the templates write.
 */

/** FR-004: the prebuilt pages, by path under the output folder. */
export const PREBUILT_PAGES = ['index.html', 'search/index.html', 'privacy/index.html'] as const;

/** FR-004: what every other address gets — the page as it loads without prebuilding. */
export const CLIENT_INDEX = 'index.csr.html';

/** FR-017: the list area's message when scripts are off. */
export const SCRIPTS_MESSAGE = 'Searching needs scripts to be enabled in your browser.';

/** FR-001 (changed 2026-12-06): the sentence the owner dropped from the initial hint. */
const DROPPED_HINT = 'Results appear as you type';

/** FR-014: the only account wording a prebuilt page may carry. */
const CHECKING = 'Checking sign-in';

/**
 * FR-005, FR-014, SC-005 (changed 2026-12-06): account and sync **states** that would be a guess (or
 * someone's state) on a shared page. Not the neutral "Checking sign-in" FR-014 requires, and — scanned in
 * the header only — not the privacy policy's own text FR-002 requires.
 */
const PERSONAL_WORDING: readonly (readonly [string, RegExp])[] = [
    ['Not signed in', /\bnot signed in\b/i],
    ['Signed in', /\bsigned in\b/i],
    ['Sign in', /\bsign in\b/i],
    ['Sign up', /\bsign[- ]up\b/i],
    ['Sign out', /\bsign[- ]out\b/i],
    ['Your account', /\byour account\b/i],
    ['Account unavailable', /\bunavailable\b/i],
    ['Sync', /\bsync\b/i],
    ['Up to date', /\bup to date\b/i],
    ['Sending', /\bsending\b/i],
    ['Waiting', /\bwaiting\b/i],
    ['Offline', /\boffline\b/i],
    ['Clear history', /\bclear history\b/i],
];

const EMAIL = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;

/** The operator's published contact in the privacy policy (FR-002) — public, the same for every visitor. */
const OPERATOR_CONTACT = 'oleh.cherednik@gmail.com';

/** Every check of the built output; `pages` maps each HTML file under the output folder to its text. */
export function checkPrebuiltPages(pages: ReadonlyMap<string, string>, privacyHeadings: readonly string[]): string[] {
    const problems = checkPageSet([...pages.keys()]);
    const at = (file: string, found: readonly string[]): string[] => found.map(problem => `${file}: ${problem}`);
    for (const [file, html] of pages) {
        if (file === CLIENT_INDEX) problems.push(...at(file, checkClientIndex(html)));
        else if (file === 'privacy/index.html') {
            problems.push(
                ...at(file, [
                    ...checkPrivacyPage(html, privacyHeadings),
                    ...checkPersonalData(html, 'header'),
                    ...checkFonts(html),
                ]),
            );
        } else if (isPrebuilt(file)) {
            problems.push(
                ...at(file, [...checkSearchPage(html), ...checkPersonalData(html, 'page'), ...checkFonts(html)]),
            );
        }
    }
    return problems;
}

/** FR-004: exactly the three prebuilt pages and `index.csr.html`, nothing else. */
export function checkPageSet(files: readonly string[]): string[] {
    const expected = new Set<string>([...PREBUILT_PAGES, CLIENT_INDEX]);
    return [
        ...[...expected].filter(file => !files.includes(file)).map(file => `${file} is missing`),
        ...files
            .filter(file => !expected.has(file))
            .map(file => `${file} is prebuilt, but only ${PREBUILT_PAGES.join(', ')} may be (FR-004)`),
    ];
}

/** FR-001, FR-003, FR-011, FR-014, FR-017 (annotated-images FR-024, FR-025): the search page in its initial state. */
export function checkSearchPage(html: string): string[] {
    const problems = noRefresh(html);
    const header = headerOf(html);
    if (header === null || !header.includes('NASA Image Search')) problems.push('no header with the app title');
    const field = /<input\b[^>]*\baria-label="Search phrase"[^>]*>/.exec(html)?.[0];
    if (field === undefined) problems.push('no search field with its label "Search phrase"');
    else if (!/\sautofocus(?:=""|\s|>)/.test(field)) problems.push('the search field has no autofocus (FR-011)');
    if (!html.includes('Search the NASA image library')) problems.push('no initial hint');
    if (html.includes(DROPPED_HINT))
        problems.push(`the hint still says "${DROPPED_HINT}" (FR-001, changed 2026-12-06)`);
    // Annotated-images FR-024, FR-025: the images control from the first paint, collapsed, the same for everyone.
    const images = /<button\b[^>]*\baria-label="Images with polygons"[^>]*>/.exec(html)?.[0];
    if (images === undefined) problems.push('no "Images with polygons" button (annotated-images FR-024)');
    else if (!/\saria-expanded="false"/.test(images)) {
        problems.push('the "Images with polygons" button is not drawn collapsed (annotated-images FR-025)');
    }
    if (!new RegExp(`<noscript\\b[^>]*>\\s*${escape(SCRIPTS_MESSAGE)}\\s*</noscript>`).test(html)) {
        problems.push(`no scripts message "${SCRIPTS_MESSAGE}" (FR-017)`);
    }
    if (header !== null && !header.includes(CHECKING)) problems.push(`the account area does not say "${CHECKING}"`);
    return problems;
}

/** FR-002: the whole policy — its title and every heading of the page's template. */
export function checkPrivacyPage(html: string, headings: readonly string[]): string[] {
    const problems = noRefresh(html);
    if (!/<h1\b[^>]*>\s*Privacy Policy\s*<\/h1>/.test(html)) problems.push('no "Privacy Policy" title');
    for (const heading of headings) {
        if (!new RegExp(`<h2\\b[^>]*>\\s*${escape(heading)}\\s*</h2>`).test(html)) {
            problems.push(`no heading "${heading}"`);
        }
    }
    return problems;
}

/** FR-004: every other address starts from an empty app root, as without prerender. */
export function checkClientIndex(html: string): string[] {
    return /<app-root\b[^>]*>\s*<\/app-root>/.test(html) ? [] : ['the app root is not empty'];
}

/**
 * FR-005, FR-014: nothing personal. An email anywhere (scripts and Angular's state included), an HTTP
 * transfer-cache entry in the state, and account or sync wording other than "Checking sign-in" — in the
 * whole page, or in the header only (`'header'`: the privacy policy's prose talks about accounts).
 */
export function checkPersonalData(html: string, scope: 'page' | 'header'): string[] {
    const problems: string[] = [];
    const withoutStyles = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');
    const email = (withoutStyles.match(EMAIL) ?? []).find(found => found.toLowerCase() !== OPERATOR_CONTACT);
    if (email !== undefined) problems.push(`an email address "${email}"`);
    problems.push(...transferCacheEntries(html));
    let text: string;
    if (scope === 'header') {
        const header = headerOf(html);
        // Nothing to scan is not a clean scan: the page's account area went missing (review, 2026-12-06).
        if (header === null) return [...problems, 'no header to scan for account wording (FR-014)'];
        text = header;
    } else {
        text = (/<body\b[^>]*>([\s\S]*)<\/body>/.exec(withoutStyles)?.[1] ?? withoutStyles).replace(
            /<script\b[^>]*>[\s\S]*?<\/script>/g,
            '',
        );
    }
    const neutral = text.replaceAll(CHECKING, '').replaceAll('Account: checking sign-in', '');
    for (const [wording, pattern] of PERSONAL_WORDING) {
        if (pattern.test(neutral)) problems.push(`account or sync wording "${wording}" (FR-005, FR-014)`);
    }
    return problems;
}

/** FR-007: no web font, so text is never invisible while one loads. */
export function checkFonts(html: string): string[] {
    return /@font-face/i.test(html) ? ['an @font-face (FR-007)'] : [];
}

function isPrebuilt(file: string): boolean {
    return (PREBUILT_PAGES as readonly string[]).includes(file);
}

function noRefresh(html: string): string[] {
    return /http-equiv=["']?refresh/i.test(html)
        ? ['a meta refresh — a redirect page, one more round trip (FR-003)']
        : [];
}

function headerOf(html: string): string | null {
    return /<header\b[\s\S]*?<\/header>/.exec(html)?.[0] ?? null;
}

/** Keys of Angular's transferred state other than hydration's own (`__nghData__`, `__nghDeferData__`). */
function transferCacheEntries(html: string): string[] {
    const json = /<script id="ng-state" type="application\/json">([\s\S]*?)<\/script>/.exec(html)?.[1];
    if (json === undefined) return [];
    let state: unknown;
    try {
        state = JSON.parse(json.replaceAll('&q;', '"'));
    } catch {
        return ['the ng-state script is not JSON'];
    }
    if (typeof state !== 'object' || state === null) return [];
    return Object.keys(state)
        .filter(key => !key.startsWith('__ngh'))
        .map(key => `an HTTP transfer cache entry "${key}" in ng-state (FR-005)`);
}

function escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
