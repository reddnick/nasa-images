import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { VirtualRowDirective } from './virtual-row.directive';
import { VirtualRowsDirective } from './virtual-rows.directive';

@Component({
    imports: [VirtualRowsDirective, VirtualRowDirective],
    template: `
        <div data-testid="rows" [appVirtualRows]="range()" [rowHeight]="88">
            @for (index of indexes(); track index) {
                <div data-testid="row" [appVirtualRow]="index" [rowHeight]="88"></div>
            }
        </div>
    `,
})
class HostComponent {
    readonly range = signal({ start: 0, end: 3 });
    readonly indexes = signal([0, 1, 2]);
}

describe('VirtualRowsDirective and VirtualRowDirective', () => {
    async function render(): Promise<{ host: HTMLElement; component: HostComponent; stable: () => Promise<void> }> {
        const fixture = TestBed.createComponent(HostComponent);
        await fixture.whenStable();
        return {
            host: fixture.nativeElement as HTMLElement,
            component: fixture.componentInstance,
            stable: () => fixture.whenStable(),
        };
    }

    it('FR-013: a row sits at its absolute index, one row height apart', async () => {
        const { host } = await render();
        const tops = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="row"]')).map(row => row.style.top);
        expect(tops).toEqual(['0px', '88px', '176px']);
    });

    it('FR-013: the container is as tall as the rendered rows and cancels the wrapper offset of the range start', async () => {
        const { host, component, stable } = await render();
        const rows = host.querySelector<HTMLElement>('[data-testid="rows"]');
        expect(rows?.style.height).toBe('264px');
        expect(rows?.style.transform).toBe('translateY(0px)');

        component.range.set({ start: 10, end: 14 });
        component.indexes.set([10, 11, 12, 13]);
        await stable();

        expect(rows?.style.height).toBe('352px');
        expect(rows?.style.transform).toBe('translateY(-880px)');
        // row 10 sits at 880 px, so with the container moved up 880 px it lands where the CDK wrapper put the range
        expect(host.querySelector<HTMLElement>('[data-testid="row"]')?.style.top).toBe('880px');
    });

    it('FR-013: a row that stays rendered keeps its layout when the range moves (no layout shift)', async () => {
        const { host, component, stable } = await render();
        component.range.set({ start: 0, end: 4 });
        component.indexes.set([0, 1, 2, 3]);
        await stable();
        const second = host.querySelectorAll<HTMLElement>('[data-testid="row"]')[1];
        expect(second?.style.top).toBe('88px');
    });
});
