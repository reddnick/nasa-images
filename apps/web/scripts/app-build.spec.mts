import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { appBuildDefine, ngBuildArgs } from './app-build.mts';

describe('app-build', () => {
    it('PWA FR-018: defines APP_BUILD as an object literal with the short sha and the build time', () => {
        const define = appBuildDefine('a1b2c3d', new Date('2026-12-06T10:00:00.000Z'));
        assert.equal(define, 'APP_BUILD={"id":"a1b2c3d","builtAt":"2026-12-06T10:00:00.000Z"}');
    });

    it('PWA FR-018: a build outside git says "unknown" rather than failing', () => {
        assert.match(appBuildDefine(null, new Date(0)), /^APP_BUILD=\{"id":"unknown",/);
    });

    it('keeps the stats file the preload step reads, and passes the define', () => {
        assert.deepEqual(ngBuildArgs('APP_BUILD={}'), ['build', '--stats-json', '--define', 'APP_BUILD={}']);
    });

    it('passes further ng build arguments on — the client-only baseline keeps its define too', () => {
        assert.deepEqual(ngBuildArgs('APP_BUILD={}', ['--configuration', 'production,csr']), [
            'build',
            '--stats-json',
            '--define',
            'APP_BUILD={}',
            '--configuration',
            'production,csr',
        ]);
    });
});
