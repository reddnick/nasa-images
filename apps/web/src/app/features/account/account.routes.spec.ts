import { ACCOUNT_ROUTES, PRIVACY_ROUTES } from './account.routes';
import { signedInGuard } from './guards/signed-in.guard';
import { signedOutGuard } from './guards/signed-out.guard';

describe('account routes', () => {
    it.each([
        ['', 'Your account · NASA Image Search', signedInGuard],
        ['sign-in', 'Sign in · NASA Image Search', signedOutGuard],
        ['sign-up', 'Create an account · NASA Image Search', signedOutGuard],
    ])('/account/%s has its title and guard, and loads its page lazily', (path, title, guard) => {
        const route = ACCOUNT_ROUTES.find(candidate => candidate.path === path);
        expect(route?.title).toBe(title);
        expect(route?.canActivate).toEqual([guard]);
        expect(route?.loadComponent).toBeTypeOf('function');
    });

    it('FR-023: /privacy is readable without an account', () => {
        const [route] = PRIVACY_ROUTES;
        expect(route?.title).toBe('Privacy policy · NASA Image Search');
        expect(route?.canActivate).toBeUndefined();
        expect(route?.loadComponent).toBeTypeOf('function');
    });
});
