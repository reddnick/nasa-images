import { TestBed } from '@angular/core/testing';

import { SessionEvents, SessionLossReason } from './session-events';

describe('SessionEvents', () => {
    it('sync FR-017, FR-024: a reported loss reaches every listener with its reason', () => {
        const events = TestBed.inject(SessionEvents);
        const heard: SessionLossReason[] = [];
        const subscription = events.lost$.subscribe(reason => heard.push(reason));

        events.report('session-expired');
        events.report('account-deleted');

        expect(heard).toEqual(['session-expired', 'account-deleted']);
        subscription.unsubscribe();
    });

    it('is one root instance, so core and the account feature share it', () => {
        expect(TestBed.inject(SessionEvents)).toBe(TestBed.inject(SessionEvents));
    });
});
