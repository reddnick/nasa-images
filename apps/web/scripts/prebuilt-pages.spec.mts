import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    checkClientIndex,
    checkFonts,
    checkPageSet,
    checkPersonalData,
    checkPrebuiltPages,
    checkPrivacyPage,
    checkSearchPage,
} from './prebuilt-pages.mts';

/** Fixture pages shaped like the build's output: a header, the routed page, Angular's ng-state. */
const HEADER =
    '<header class="sticky"><div><a routerlink="/" href="/">NASA Image Search</a>' +
    '<div class="ml-auto"><app-account-menu><button type="button" aria-label="Account: checking sign-in" disabled="">' +
    '<mat-spinner aria-label="Checking sign-in"></mat-spinner><span class="truncate">Checking sign-in</span>' +
    '</button></app-account-menu></div></div></header>';

const NG_STATE = '<script id="ng-state" type="application/json">{"__nghData__":[{}],"__nghDeferData__":{}}</script>';

function page(main: string, state = NG_STATE): string {
    return (
        '<!DOCTYPE html><html lang="en"><head><title>NASA Image Search</title>' +
        '<style>:root{color-scheme:light dark}</style><link rel="stylesheet" href="styles-S.css"></head>' +
        `<body><app-root ng-server-context="ssg">${HEADER}<main>${main}</main></app-root>` +
        `<script src="main-M.js" type="module"></script>${state}</body></html>`
    );
}

const SEARCH_MAIN =
    '<app-search-page><section><div><app-search-box><mat-form-field>' +
    '<input matinput="" type="search" placeholder="Search NASA images…" aria-label="Search phrase" autofocus="" maxlength="100">' +
    '</mat-form-field></app-search-box>' +
    '<div data-search-row-extra=""><app-annotated-images-control><button type="button" aria-label="Images with polygons" aria-expanded="false"></button></app-annotated-images-control></div></div>' +
    '<app-async-state kind="hint"><p>Search the NASA image library</p></app-async-state>' +
    '<noscript>Searching needs scripts to be enabled in your browser.</noscript>' +
    '<div data-app-load-failed="" hidden="" role="alert">The app could not load <button type="button" data-app-reload="">Reload</button></div>' +
    '</section></app-search-page>';

const SEARCH = page(SEARCH_MAIN);

const HEADINGS = ['Without an account', 'Contact'];

const PRIVACY = page(
    '<app-privacy-policy-page><article><h1 tabindex="-1">Privacy Policy</h1>' +
        '<h2 _ngcontent-ng-c1="">Without an account</h2><p>Your search history stays on this device. Sign in to sync it.</p>' +
        '<h2 _ngcontent-ng-c1="">Contact</h2><p>The operator.</p></article></app-privacy-policy-page>',
);

const CLIENT_INDEX =
    '<!doctype html><html lang="en"><head><title>NASA Image Search</title></head>' +
    '<body><app-root></app-root><script src="main-M.js" type="module"></script></body></html>';

const REDIRECT =
    '<!DOCTYPE html><html><head><title>Redirecting</title><meta http-equiv="refresh" content="0; url=/search"></head>' +
    '<body><pre>Redirecting to <a href="/search">/search</a></pre></body></html>';

function pages(overrides: Record<string, string> = {}): Map<string, string> {
    return new Map(
        Object.entries({
            'index.html': SEARCH,
            'search/index.html': SEARCH,
            'privacy/index.html': PRIVACY,
            'index.csr.html': CLIENT_INDEX,
            ...overrides,
        }),
    );
}

describe('checkPrebuiltPages', () => {
    it('FR-001–FR-005, FR-007, FR-014, FR-017: a build shaped as planned passes', () => {
        assert.deepEqual(checkPrebuiltPages(pages(), HEADINGS), []);
    });

    it('FR-003: the root address must be the search page itself, not a redirect page', () => {
        const problems = checkPrebuiltPages(pages({ 'index.html': REDIRECT }), HEADINGS);
        assert.ok(problems.some(p => p.startsWith('index.html:') && /refresh/.test(p)));
    });

    it('names every page that fails, so one build log lists them all', () => {
        const problems = checkPrebuiltPages(
            pages({ 'index.html': REDIRECT, 'privacy/index.html': page('<p>Loading…</p>') }),
            HEADINGS,
        );
        assert.ok(problems.some(p => p.startsWith('index.html:')));
        assert.ok(problems.some(p => p.startsWith('privacy/index.html:')));
    });
});

describe('checkPageSet', () => {
    it('FR-004: exactly the three prebuilt pages and index.csr.html', () => {
        assert.deepEqual(checkPageSet(['index.html', 'search/index.html', 'privacy/index.html', 'index.csr.html']), []);
    });

    it('FR-004: a fourth prebuilt page (an account form) is refused', () => {
        const problems = checkPageSet([
            'index.html',
            'search/index.html',
            'privacy/index.html',
            'account/sign-in/index.html',
            'index.csr.html',
        ]);
        assert.ok(problems.some(p => p.includes('account/sign-in/index.html')));
    });

    it('FR-004: a missing page or a missing index.csr.html is refused', () => {
        assert.ok(checkPageSet(['index.html', 'search/index.html', 'index.csr.html']).some(p => p.includes('privacy')));
        assert.ok(
            checkPageSet(['index.html', 'search/index.html', 'privacy/index.html']).some(p =>
                p.includes('index.csr.html'),
            ),
        );
    });
});

describe('checkSearchPage', () => {
    it('FR-001: the header, the autofocused field with its label and the hint pass', () => {
        assert.deepEqual(checkSearchPage(SEARCH), []);
    });

    it('FR-001: a page without the header is refused', () => {
        assert.ok(checkSearchPage(SEARCH.replace(HEADER, '')).length > 0);
    });

    it('FR-001, FR-011: a field without autofocus is refused', () => {
        assert.ok(checkSearchPage(SEARCH.replace(' autofocus=""', '')).some(p => /autofocus/.test(p)));
    });

    it('FR-001: a field without its label is refused', () => {
        assert.ok(checkSearchPage(SEARCH.replace(' aria-label="Search phrase"', '')).some(p => /field/.test(p)));
    });

    it('FR-001: a page without the initial hint is refused', () => {
        assert.ok(checkSearchPage(SEARCH.replace('Search the NASA image library', '')).some(p => /hint/.test(p)));
    });

    it('FR-001 (changed 2026-12-06): a hint that still says "Results appear as you type" is refused', () => {
        const withSentence = SEARCH.replace(
            '<p>Search the NASA image library</p>',
            '<p>Search the NASA image library</p><p>Results appear as you type — no button, no Enter.</p>',
        );
        assert.ok(checkSearchPage(withSentence).some(p => /Results appear as you type/.test(p)));
    });

    it('FR-001, annotated-images FR-024: a page without the "Images with polygons" button is refused', () => {
        const without = SEARCH.replace(' aria-label="Images with polygons"', '');
        assert.ok(checkSearchPage(without).some(p => /Images with polygons/.test(p)));
    });

    it('annotated-images FR-025: the button is drawn collapsed, the same for every visitor', () => {
        const open = SEARCH.replace('aria-expanded="false"', 'aria-expanded="true"');
        assert.ok(checkSearchPage(open).some(p => /Images with polygons/.test(p)));
    });

    it('FR-003: a meta refresh is refused', () => {
        assert.ok(checkSearchPage(REDIRECT).some(p => /refresh/.test(p)));
    });

    it('FR-017: a page without the scripts message is refused', () => {
        const without = SEARCH.replace(
            '<noscript>Searching needs scripts to be enabled in your browser.</noscript>',
            '',
        );
        assert.ok(checkSearchPage(without).some(p => /scripts/.test(p)));
    });

    it('FR-014: the account area must show the neutral "Checking sign-in"', () => {
        assert.ok(
            checkSearchPage(SEARCH.replaceAll('Checking sign-in', 'Not signed in')).some(p => /Checking/.test(p)),
        );
    });
});

describe('checkPrivacyPage', () => {
    it('FR-002: the policy with every heading passes', () => {
        assert.deepEqual(checkPrivacyPage(PRIVACY, HEADINGS), []);
    });

    it('FR-002: a missing heading is refused by name', () => {
        assert.ok(checkPrivacyPage(PRIVACY, [...HEADINGS, 'Deleting everything']).some(p => p.includes('Deleting')));
    });

    it('FR-002: a page without the policy title is refused', () => {
        assert.ok(checkPrivacyPage(PRIVACY.replace('Privacy Policy', 'Loading'), HEADINGS).length > 0);
    });
});

describe('checkClientIndex', () => {
    it('FR-004: index.csr.html has an empty app-root', () => {
        assert.deepEqual(checkClientIndex(CLIENT_INDEX), []);
    });

    it('FR-004: index.csr.html with a rendered page is refused', () => {
        assert.ok(checkClientIndex(SEARCH).length > 0);
    });
});

describe('checkPersonalData', () => {
    it('FR-005: the neutral search page passes', () => {
        assert.deepEqual(checkPersonalData(SEARCH, 'page'), []);
    });

    it('FR-005: an email anywhere is refused, inside a script too', () => {
        assert.ok(
            checkPersonalData(SEARCH.replace('Checking sign-in</span>', 'ann@example.com</span>'), 'page').length,
        );
        const inState = SEARCH.replace('"__nghDeferData__":{}', '"__nghDeferData__":{"a":"ann@example.com"}');
        assert.ok(checkPersonalData(inState, 'page').some(p => /email/.test(p)));
    });

    it("FR-002, SC-005: the operator's published contact address is not a visitor's data; any other address still is", () => {
        const withContact = SEARCH.replace(
            'Checking sign-in</span>',
            'Checking sign-in</span><a>oleh.cherednik@gmail.com</a>',
        );
        assert.deepEqual(checkPersonalData(withContact, 'page'), []);
        const withBoth = withContact.replace('</a>', '</a><span>ann@example.com</span>');
        assert.ok(checkPersonalData(withBoth, 'page').some(p => /ann@example\.com/.test(p)));
    });

    for (const [shown, reported] of [
        ['Not signed in', 'Not signed in'],
        ['Sign in', 'Sign in'],
        ['Sign up', 'Sign up'],
        ['Sign out', 'Sign out'],
        ['Your account', 'Your account'],
        ['Account unavailable', 'Account unavailable'],
        ['Sync: Up to date', 'Sync'],
        // SC-005 (changed 2026-12-06): every sync status word, also without the "Sync:" prefix.
        ['Up to date', 'Up to date'],
        ['Sending…', 'Sending'],
        ['Waiting — offline', 'Waiting'],
        ['Offline', 'Offline'],
    ] as const) {
        it(`FR-005, FR-014: "${shown}" in the page is refused`, () => {
            const html = SEARCH.replace('Checking sign-in</span>', `${shown}</span>`);
            assert.ok(checkPersonalData(html, 'page').some(p => p.includes(`"${reported}"`)));
        });
    }

    it('FR-005: a "Clear history" control is refused', () => {
        const html = SEARCH.replace(
            '<noscript>',
            '<button type="button" aria-label="Clear history"></button><noscript>',
        );
        assert.ok(checkPersonalData(html, 'page').some(p => p.includes('Clear history')));
    });

    it('FR-005: an HTTP transfer-cache entry in ng-state is refused', () => {
        const html = page(SEARCH_MAIN, NG_STATE.replace('{"__nghData__"', '{"1234567":{"b":{},"s":200},"__nghData__"'));
        assert.ok(checkPersonalData(html, 'page').some(p => /transfer cache/.test(p)));
    });

    it('FR-005, FR-014: a privacy page without a header is a problem, not a clean scan (review MEDIUM)', () => {
        const headerless = PRIVACY.replace(HEADER, '');
        assert.ok(checkPersonalData(headerless, 'header').some(p => /no header/.test(p)));
        assert.ok(
            checkPrebuiltPages(pages({ 'privacy/index.html': headerless }), HEADINGS).some(
                p => p.startsWith('privacy/index.html:') && /no header/.test(p),
            ),
        );
    });

    it('FR-005: on the privacy page only the header is scanned — its prose talks about signing in', () => {
        assert.deepEqual(checkPersonalData(PRIVACY, 'header'), []);
        const signedOut = PRIVACY.replaceAll('Checking sign-in', 'Not signed in');
        assert.ok(checkPersonalData(signedOut, 'header').length > 0);
    });
});

describe('checkFonts', () => {
    it('FR-007: a page with no web font passes', () => {
        assert.deepEqual(checkFonts(SEARCH), []);
    });

    it('FR-007: an @font-face is refused', () => {
        const html = SEARCH.replace(
            ':root{color-scheme:light dark}',
            '@font-face{font-family:x;src:url(x.woff2)}:root{color-scheme:light dark}',
        );
        assert.ok(checkFonts(html).some(p => /font-face/.test(p)));
    });
});
