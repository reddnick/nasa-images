/**
 * Runs before every unit test file (angular.json → test.options.setupFiles).
 * jsdom has no IndexedDB: `fake-indexeddb/auto` installs an in-memory one on
 * the global, so the PWA Offline Store (core/offline) runs against the real
 * API shape (ADR-0011). Each test file starts with an empty factory.
 */
import 'fake-indexeddb/auto';
import { afterAll } from 'vitest';

/**
 * fake-indexeddb clones every stored value with the global `structuredClone`,
 * which is Node's: it knows Node's `Blob` but not jsdom's, and turns a jsdom
 * `Blob` into `{}`. A `Blob` is immutable, so handing the same one back is
 * what a clone means for it — the Offline Store keeps image bodies as Blobs.
 */
const nodeStructuredClone = globalThis.structuredClone;
globalThis.structuredClone = <T>(value: T, options?: StructuredSerializeOptions): T =>
    value instanceof Blob ? value : nodeStructuredClone(value, options);

/**
 * jsdom has no layout engine and no scrolling: the CDK virtual scroll
 * viewport calls `scrollTo` on its element, which must exist but need not
 * do anything — the real behaviour is covered by the Playwright e2e tests.
 */
if (typeof Element.prototype.scrollTo !== 'function') {
    Element.prototype.scrollTo = (): void => undefined;
}

// Angular Material measures form fields with ResizeObserver, which jsdom lacks.
if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
        observe(): void {
            return undefined;
        }
        unobserve(): void {
            return undefined;
        }
        disconnect(): void {
            return undefined;
        }
    };
}

/**
 * Test files share a worker (the unit-test builder runs them without isolation). Importing the server
 * config sets Angular's global `ngServerMode` (`provideServerRendering`) as the file loads, and nothing
 * unsets it: every later file in that worker would render as the server does, where `afterNextRender`
 * never runs. The unit tests are browser tests, so each file ends with the flag gone.
 */
afterAll(() => {
    Reflect.deleteProperty(globalThis, 'ngServerMode');
});
