import { DEFAULT_RETURN_URL, safeReturnUrl } from './return-url';

describe('safeReturnUrl (open redirect)', () => {
    it.each(['/account', '/search?q=moon', '/search#top', '/privacy'])('keeps the app URL %s', url => {
        expect(safeReturnUrl(url)).toBe(url);
    });

    it.each([
        null,
        undefined,
        '',
        'account',
        '//evil.example/path',
        '/\\evil.example',
        'https://evil.example/',
        'javascript:alert(1)',
        '/%2F%2Fevil.example',
        ' /search',
    ])('falls back to /search for %s', url => {
        expect(safeReturnUrl(url)).toBe(DEFAULT_RETURN_URL);
        expect(DEFAULT_RETURN_URL).toBe('/search');
    });
});
