import { firstValueFrom, of } from 'rxjs';

import { ConfirmDialogData, LazyDialog } from '../../../shared';

import { confirmOtherAccount, confirmSignOut } from './sync-dialogs';

/** `LazyDialog.confirm` answering `answer` (its own spec covers Escape, the backdrop and Cancel as a no). */
function dialogAnswering(answer: boolean): { dialog: Pick<LazyDialog, 'confirm'>; asked: ConfirmDialogData[] } {
    const asked: ConfirmDialogData[] = [];
    const dialog = {
        confirm: (data: ConfirmDialogData) => {
            asked.push(data);
            return of(answer);
        },
    };
    return { dialog, asked };
}

describe('sync dialogs', () => {
    it('FR-022: the sign-out warning names the count; the default — Escape, the backdrop — waits', async () => {
        const { dialog, asked } = dialogAnswering(false);
        expect(await firstValueFrom(confirmSignOut(dialog, 3))).toBe(false);
        expect(asked).toEqual([
            {
                title: 'Changes not sent yet',
                message: '3 changes have not reached your account yet. Signing out now loses them.',
                cancelLabel: 'Wait for them',
                confirmLabel: 'Sign out anyway',
            },
        ]);
        expect(await firstValueFrom(confirmSignOut(dialogAnswering(true).dialog, 3))).toBe(true);
    });

    it("FR-018: another account's copy — the default cancels", async () => {
        const { dialog, asked } = dialogAnswering(false);
        expect(await firstValueFrom(confirmOtherAccount(dialog, 0))).toBe(false);
        expect(asked[0]).toMatchObject({ cancelLabel: 'Cancel', confirmLabel: 'Continue' });
        expect(asked[0]?.message).toMatch(/another account's data/i);
    });
});
