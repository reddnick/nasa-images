import { accountError } from '../data/account-errors';
import { ACCOUNT_MESSAGES } from '../data/account-messages';
import { Account } from '../data/account.models';

import { Operation, Session, SignedOutReason } from './account.reducer';
import {
    selectIsSubmitting,
    selectAccount,
    selectAccountHeader,
    selectAccountPageView,
    selectIsSignedIn,
    selectSessionNotice,
    selectSignInView,
    selectSignUpView,
} from './account.selectors';

const ANN: Account = {
    id: 'a1',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};
const IDLE: Operation = { status: 'idle' };
const UNAVAILABLE = accountError('unavailable', 'x');
const signedOut = (reason: SignedOutReason): Session =>
    reason === 'deleted-here' ? { status: 'signed-out', reason, way: 'password' } : { status: 'signed-out', reason };

describe('account selectors', () => {
    it('FR-009: the account and "signed in" only for a signed-in session', () => {
        expect(selectAccount.projector({ status: 'signed-in', account: ANN })).toBe(ANN);
        expect(selectIsSignedIn.projector({ status: 'signed-in', account: ANN })).toBe(true);
        for (const session of [
            { status: 'checking' },
            signedOut('none'),
            { status: 'unavailable', error: UNAVAILABLE },
        ] as const) {
            expect(selectAccount.projector(session)).toBeNull();
            expect(selectIsSignedIn.projector(session)).toBe(false);
        }
    });

    it('FR-009: the header shows checking, signed-out, the email, or unavailable', () => {
        expect(selectAccountHeader.projector({ status: 'checking' })).toEqual({ status: 'checking' });
        expect(selectAccountHeader.projector(signedOut('session-expired'))).toEqual({ status: 'signed-out' });
        expect(selectAccountHeader.projector({ status: 'signed-in', account: ANN })).toEqual({
            status: 'signed-in',
            email: 'ann@example.com',
        });
        expect(selectAccountHeader.projector({ status: 'unavailable', error: UNAVAILABLE })).toEqual({
            status: 'unavailable',
        });
    });

    it.each<[SignedOutReason, string | null]>([
        ['session-expired', ACCOUNT_MESSAGES.sessionExpired],
        ['account-deleted', ACCOUNT_MESSAGES.accountDeleted],
        ['signed-out-elsewhere', ACCOUNT_MESSAGES.signedOutElsewhere],
        ['deleted-elsewhere', ACCOUNT_MESSAGES.deletedHere],
        ['none', null],
        ['signed-out', null],
        ['deleted-here', null],
    ])('FR-008, sync FR-017/FR-024: the notice after %s', (reason, notice) => {
        expect(selectSessionNotice.projector(signedOut(reason))).toBe(notice);
    });

    it('the notice is null while signed in', () => {
        expect(selectSessionNotice.projector({ status: 'signed-in', account: ANN })).toBeNull();
    });

    it('the sign-in view carries its operation and the notice; sign-up its operation', () => {
        expect(selectSignInView.projector(IDLE, ACCOUNT_MESSAGES.sessionExpired)).toEqual({
            operation: IDLE,
            notice: ACCOUNT_MESSAGES.sessionExpired,
        });
        expect(selectSignUpView.projector({ status: 'pending' })).toEqual({ operation: { status: 'pending' } });
    });

    it('the account page has four states', () => {
        const project = (session: Session): ReturnType<typeof selectAccountPageView.projector> =>
            selectAccountPageView.projector(session, IDLE, IDLE, IDLE, IDLE);
        expect(project({ status: 'checking' })).toEqual({ status: 'loading' });
        expect(project({ status: 'unavailable', error: UNAVAILABLE })).toEqual({ status: 'error', error: UNAVAILABLE });
        expect(project(signedOut('none'))).toEqual({ status: 'signed-out' });
        expect(project({ status: 'signed-in', account: ANN })).toEqual({
            status: 'ready',
            account: ANN,
            signOut: IDLE,
            signOutOthers: IDLE,
            changePassword: IDLE,
            deleteAccount: IDLE,
        });
    });

    it('PWA FR-015: an account form being submitted — sign-in, sign-up, password change or deletion — holds an update back', () => {
        const PENDING: Operation = { status: 'pending' };
        expect(selectIsSubmitting.projector(IDLE, IDLE, IDLE, IDLE)).toBe(false);
        expect(selectIsSubmitting.projector(PENDING, IDLE, IDLE, IDLE)).toBe(true);
        expect(selectIsSubmitting.projector(IDLE, PENDING, IDLE, IDLE)).toBe(true);
        expect(selectIsSubmitting.projector(IDLE, IDLE, PENDING, IDLE)).toBe(true);
        expect(selectIsSubmitting.projector(IDLE, IDLE, IDLE, PENDING)).toBe(true);
    });
});
