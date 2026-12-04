import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';

import { AccountNotices } from './account-notices';

describe('AccountNotices', () => {
    it('FR-010: a notice opens a polite snack bar with a Close action, loaded on first use', async () => {
        const open = vi.spyOn(TestBed.inject(MatSnackBar), 'open');
        await TestBed.inject(AccountNotices).show('Signed out.');
        expect(open).toHaveBeenCalledWith('Signed out.', 'Close', expect.objectContaining({ politeness: 'polite' }));
    });

    it('a snack bar that cannot load is logged, never thrown', async () => {
        const notices = TestBed.inject(AccountNotices);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(TestBed.inject(MatSnackBar), 'open').mockImplementation(() => {
            throw new Error('no overlay');
        });
        await expect(notices.show('Signed out.')).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalled();
    });
});
