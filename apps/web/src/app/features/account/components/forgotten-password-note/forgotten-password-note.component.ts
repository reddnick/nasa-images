import { Component } from '@angular/core';

/**
 * FR-014 (changed 2026-12-03): what a forgotten password means, stated
 * before it happens — on the sign-up form and under "Forgot your
 * password?" on the sign-in form. Text only: nothing recovers a password.
 */
@Component({
    selector: 'app-forgotten-password-note',
    template: `
        <div class="flex flex-col gap-2 text-sm text-on-surface-variant">
            <p>A forgotten password cannot be recovered. There is no reset.</p>
            <ul class="list-disc space-y-1 pl-5">
                <li>Your history and polygons on this device keep working without an account.</li>
                <li>
                    The account and its synced data can then be deleted only from a device that is still signed in to it
                    — by typing the account's email. Otherwise they can neither be reached nor deleted.
                </li>
                <li>A new account needs a different email unless the old account was deleted.</li>
            </ul>
        </div>
    `,
})
export class ForgottenPasswordNoteComponent {}
