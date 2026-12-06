import { TestBed } from '@angular/core/testing';

import { APP_VERSION, resolveAppBuild } from './app-version.token';

describe('APP_VERSION', () => {
    it('FR-018: without a build-time id (ng serve, ng test) the app runs as the "dev" build', () => {
        expect(TestBed.inject(APP_VERSION)).toEqual({ id: 'dev', builtAt: '1970-01-01T00:00:00Z' });
    });

    it('FR-016, FR-018: a build that defines its id runs as that build', () => {
        const build = { id: 'a1b2c3d', builtAt: '2026-12-06T10:00:00.000Z' };
        expect(resolveAppBuild(build, false)).toBe(build);
    });

    it('FR-016, FR-018: a production build without its id fails loudly instead of ordering itself before every build', () => {
        expect(() => resolveAppBuild(undefined, false)).toThrow(/APP_BUILD/);
        expect(resolveAppBuild(undefined, true)).toEqual({ id: 'dev', builtAt: '1970-01-01T00:00:00Z' });
    });
});
