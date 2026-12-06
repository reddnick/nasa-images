import { ComponentFixture, TestBed } from '@angular/core/testing';

import { OfflineIndicatorComponent } from './offline-indicator.component';

describe('OfflineIndicatorComponent', () => {
    let fixture: ComponentFixture<OfflineIndicatorComponent>;

    async function render(shown: boolean): Promise<HTMLElement> {
        fixture = TestBed.createComponent(OfflineIndicatorComponent);
        fixture.componentRef.setInput('shown', shown);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    it('FR-019: says "Offline" in a polite status region while the device is offline', async () => {
        const host = await render(true);
        const status = host.querySelector('[role="status"]');
        expect(status?.textContent?.trim()).toBe('Offline');
    });

    it('FR-019: online, the region stays but says nothing — the change is announced when it comes', async () => {
        const host = await render(false);
        expect(host.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
        fixture.componentRef.setInput('shown', true);
        await fixture.whenStable();
        expect(host.querySelector('[role="status"]')?.textContent?.trim()).toBe('Offline');
    });
});
