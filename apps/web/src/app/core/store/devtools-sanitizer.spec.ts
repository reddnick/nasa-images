import { Action } from '@ngrx/store';

import { REDACTED, redactSecrets } from './devtools-sanitizer';

describe('redactSecrets (devtools action sanitizer)', () => {
    it('FR-018: replaces password, currentPassword and newPassword at the top of an action', () => {
        const action = {
            type: '[Account] Password Change Submitted',
            currentPassword: 'old secret',
            newPassword: 'new secret',
        };
        expect(redactSecrets(action, 1)).toEqual({
            type: '[Account] Password Change Submitted',
            currentPassword: REDACTED,
            newPassword: REDACTED,
        });
    });

    it('FR-018: reaches a password nested in the payload (deletion confirmation)', () => {
        const action = {
            type: '[Account] Deletion Submitted',
            confirmation: { confirmation: 'password', password: 'secret' },
        };
        expect(JSON.stringify(redactSecrets(action, 1))).not.toContain('secret');
    });

    it('FR-018: keeps every other field, the email included, and never mutates the action', () => {
        const action = Object.freeze({
            type: '[Account] Sign In Submitted',
            email: 'ann@example.com',
            password: 'secret',
            returnUrl: '/search',
        });
        expect(redactSecrets(action, 1)).toEqual({
            type: '[Account] Sign In Submitted',
            email: 'ann@example.com',
            password: REDACTED,
            returnUrl: '/search',
        });
        expect(action.password).toBe('secret');
    });

    it('returns an action without secrets as it is', () => {
        const action: Action = { type: '[Search] Input Changed' };
        expect(redactSecrets(action, 1)).toBe(action);
    });
});
