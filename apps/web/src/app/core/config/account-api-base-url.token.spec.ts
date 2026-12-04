import { TestBed } from '@angular/core/testing';

import { ACCOUNT_API_BASE_URL } from './account-api-base-url.token';

describe('ACCOUNT_API_BASE_URL', () => {
    it('defaults to the same-origin /api/v1 without any provider', () => {
        expect(TestBed.inject(ACCOUNT_API_BASE_URL)).toBe('/api/v1');
    });
});
