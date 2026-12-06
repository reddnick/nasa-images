import { TestBed } from '@angular/core/testing';

import { APP_VERSION } from './app-version.token';

describe('APP_VERSION', () => {
    it('FR-018: without a build-time id (ng serve, ng test) the app runs as the "dev" build', () => {
        expect(TestBed.inject(APP_VERSION)).toEqual({ id: 'dev', builtAt: '1970-01-01T00:00:00Z' });
    });
});
