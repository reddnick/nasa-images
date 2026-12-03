/**
 * Runs before every unit test file (angular.json → test.options.setupFiles).
 * jsdom has no layout engine and no scrolling: the CDK virtual scroll
 * viewport calls `scrollTo` on its element, which must exist but need not
 * do anything — the real behaviour is covered by the Playwright e2e tests.
 */
if (typeof Element.prototype.scrollTo !== 'function') {
    Element.prototype.scrollTo = (): void => undefined;
}
