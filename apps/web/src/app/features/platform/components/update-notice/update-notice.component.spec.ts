import { ComponentFixture, TestBed } from '@angular/core/testing';

import { UpdateNotice } from '../../state/platform.selectors';

import { UpdateNoticeComponent } from './update-notice.component';

describe('UpdateNoticeComponent', () => {
    let fixture: ComponentFixture<UpdateNoticeComponent>;
    let host: HTMLElement;

    async function render(notice: UpdateNotice | null): Promise<void> {
        fixture = TestBed.createComponent(UpdateNoticeComponent);
        fixture.componentRef.setInput('notice', notice);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    const button = (name: RegExp): HTMLButtonElement | undefined =>
        Array.from(host.querySelectorAll('button')).find(b =>
            name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
        );

    it('FR-014: a ready version shows a non-modal "New version — Reload" status bar with a dismiss button', async () => {
        await render({ kind: 'available' });
        const status = host.querySelector('[role="status"]');
        expect(status?.textContent).toContain('New version');
        expect(host.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
        expect(button(/^reload$/i)).toBeDefined();
        expect(button(/^dismiss$/i)?.getAttribute('aria-label')).toBe('Dismiss');
    });

    it('FR-014: Reload and Dismiss are reported', async () => {
        await render({ kind: 'available' });
        const events: string[] = [];
        fixture.componentInstance.reload.subscribe(() => events.push('reload'));
        fixture.componentInstance.dismiss.subscribe(() => events.push('dismiss'));
        button(/^reload$/i)?.click();
        button(/^dismiss$/i)?.click();
        expect(events).toEqual(['reload', 'dismiss']);
    });

    it('FR-015: while the switch waits for the user to finish, it says so, with nothing to click', async () => {
        await render({ kind: 'switching' });
        expect(host.querySelector('[role="status"]')?.textContent).toContain('Updating when you finish…');
        expect(host.querySelector('button')).toBeNull();
    });

    it('FR-014: nothing to say, nothing shown', async () => {
        await render(null);
        expect(host.textContent?.trim()).toBe('');
    });
});
