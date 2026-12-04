import { TestBed } from '@angular/core/testing';

import { ForgottenPasswordNoteComponent } from './forgotten-password-note.component';

describe('ForgottenPasswordNoteComponent', () => {
    async function render(): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(ForgottenPasswordNoteComponent);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    it('FR-014: says plainly that a forgotten password cannot be recovered', async () => {
        expect((await render()).textContent).toMatch(/cannot be recovered/i);
    });

    it('FR-014: says the device keeps working without an account', async () => {
        expect((await render()).textContent).toMatch(/history and polygons on this device keep working/i);
    });

    it('FR-014, FR-017: says a device still signed in can delete the account, and otherwise nothing can', async () => {
        const text = (await render()).textContent ?? '';
        expect(text).toMatch(/device that is still signed in/i);
        expect(text).toMatch(/can neither be reached nor deleted/i);
    });

    it('FR-014: says a new account needs a different email unless the old one was deleted', async () => {
        expect((await render()).textContent).toMatch(/different email unless the old account was deleted/i);
    });

    it('FR-014: offers no control that recovers or resets a password', async () => {
        const host = await render();
        expect(host.querySelectorAll('button, a, input')).toHaveLength(0);
    });
});
