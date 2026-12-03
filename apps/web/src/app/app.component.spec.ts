import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AppComponent } from './app.component';

describe('AppComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AppComponent],
            providers: [provideRouter([])],
        }).compileComponents();
    });

    it('renders the app name in a header link to the start page', async () => {
        const fixture = TestBed.createComponent(AppComponent);
        await fixture.whenStable();
        const link = (fixture.nativeElement as HTMLElement).querySelector('header a');
        expect(link?.textContent).toContain('NASA Image Search');
        expect(link?.getAttribute('href')).toBe('/');
    });

    it('hosts the routed page in a main landmark', async () => {
        const fixture = TestBed.createComponent(AppComponent);
        await fixture.whenStable();
        const main = (fixture.nativeElement as HTMLElement).querySelector('main router-outlet');
        expect(main).not.toBeNull();
    });
});
