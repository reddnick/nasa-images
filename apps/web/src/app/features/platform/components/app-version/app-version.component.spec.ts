import { TestBed } from '@angular/core/testing';

import { AppVersionComponent } from './app-version.component';

describe('AppVersionComponent', () => {
    it('FR-018: shows which build runs, with its date', async () => {
        const fixture = TestBed.createComponent(AppVersionComponent);
        fixture.componentRef.setInput('build', { id: 'a1b2c3d', builtAt: '2026-12-06T10:00:00Z' });
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim()).toBe(
            'Version a1b2c3d · Dec 6, 2026',
        );
    });

    it('FR-018: a development build says only "dev"', async () => {
        const fixture = TestBed.createComponent(AppVersionComponent);
        fixture.componentRef.setInput('build', { id: 'dev', builtAt: '1970-01-01T00:00:00Z' });
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim()).toBe('Version dev');
    });
});
