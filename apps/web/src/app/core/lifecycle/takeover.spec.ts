import { DOCUMENT } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { APP_READY_ATTRIBUTE, isFirstPage, provideTakeoverMark } from './takeover';

@Component({ selector: 'app-drawn-page', template: '<p>drawn</p>' })
class DrawnPage {}

describe('provideTakeoverMark (platform/prerender)', () => {
    const isMarked = (): boolean => TestBed.inject(DOCUMENT).documentElement.hasAttribute(APP_READY_ATTRIBUTE);

    afterEach(() => TestBed.inject(DOCUMENT).documentElement.removeAttribute(APP_READY_ATTRIBUTE));

    it('FR-013: marks <html data-app-ready> after the first page is drawn', async () => {
        TestBed.configureTestingModule({
            providers: [provideRouter([{ path: '', component: DrawnPage }]), provideTakeoverMark()],
        });
        expect(isMarked()).toBe(false);

        const harness = await RouterTestingHarness.create('/');
        await harness.fixture.whenStable();

        expect(harness.routeNativeElement?.textContent).toContain('drawn');
        expect(isMarked()).toBe(true);
    });

    it('FR-013: never marks it after a failed first navigation, so the load-failure message can show', async () => {
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    { path: '', loadComponent: () => Promise.reject(new Error('chunk failed to load')) },
                    { path: 'later', component: DrawnPage },
                ]),
                provideTakeoverMark(),
            ],
        });

        const harness = await RouterTestingHarness.create();
        await expect(harness.navigateByUrl('/')).rejects.toThrow('chunk failed to load');
        await harness.fixture.whenStable();
        expect(isMarked()).toBe(false);

        await harness.navigateByUrl('/later');
        await harness.fixture.whenStable();
        expect(isMarked()).toBe(false);
    });
});

describe('isFirstPage', () => {
    afterEach(() => document.documentElement.removeAttribute(APP_READY_ATTRIBUTE));

    it('FR-011: the page drawn before the takeover mark is the first; any later one is not', () => {
        expect(isFirstPage(document)).toBe(true);
        document.documentElement.setAttribute(APP_READY_ATTRIBUTE, '');
        expect(isFirstPage(document)).toBe(false);
    });
});
