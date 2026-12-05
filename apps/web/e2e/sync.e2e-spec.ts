import {
    accountButton,
    drawTriangle,
    EMAIL,
    field,
    indicator,
    openDevice,
    openSearch,
    OTHER_EMAIL,
    outboxSize,
    PASSWORD,
    returnTo,
    search,
    sendToBackground,
    signedIn,
    signInWithForm,
    signOutFromMenu,
    storedPhrases,
    suggestions,
    SYNC_KEY,
    syncKeys,
} from './fixtures/sync-journeys';
import { expect, Locator, test } from './fixtures/test';

const UP_TO_DATE = 'Sync: Up to date';

test.describe('sync of history between devices', () => {
    test('SC-006, FR-001, User Story 2: without an account nothing about history or polygons leaves the device', async ({
        page,
        sync,
    }) => {
        await openSearch(page);
        await search(page, 'moon');
        await search(page, 'mars');
        await expect.poll(() => storedPhrases(page)).toEqual(['mars', 'moon']);
        await page.reload();
        await expect(field(page)).toBeFocused();
        expect(sync.requests).toEqual([]);
        await expect(indicator(page)).toHaveCount(0);
    });

    test('FR-002, FR-005, FR-007, User Story 3: signing in joins what the device holds to the account, says so, and the account gets it', async ({
        page,
        account,
        syncServer,
    }) => {
        account.addAccount(EMAIL, PASSWORD);
        syncServer.seedPhrase(EMAIL, 'venus');
        await openSearch(page, ['moon', 'mars rover']);
        await signInWithForm(page, EMAIL);
        await expect(page.getByText('Added 2 phrases and 0 images to your account.')).toBeVisible();
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['mars rover', 'moon', 'venus']);
        await expect.poll(() => storedPhrases(page)).toEqual(['mars rover', 'moon', 'venus']);
    });

    test('User Story 1, SC-001: a phrase remembered on one device is suggested on the other within 5 s of returning to it', async ({
        page,
        account,
        browser,
        syncServer,
        baseURL,
    }) => {
        signedIn(account);
        const other = await openDevice(browser, syncServer, baseURL);
        await openSearch(page);
        await openSearch(other.page);
        await expect(indicator(other.page)).toHaveAccessibleName(UP_TO_DATE);
        // The other device's suggestions are not to change under the user's eyes (FR-010).
        await field(other.page).press('Escape');

        await search(page, 'moon landing');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['moon landing']);

        const returned = Date.now();
        await returnTo(other.page);
        await expect.poll(() => storedPhrases(other.page), { timeout: 5_000 }).toEqual(['moon landing']);
        expect(Date.now() - returned).toBeLessThan(5_000);
        await field(other.page).click();
        await expect(suggestions(other.page)).toHaveText(['moon landing']);
        await other.context.close();
    });

    test('FR-019: two pages of one profile send each change once and show the same state', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        const second = await page.context().newPage();
        await openSearch(page);
        await openSearch(second);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await expect(indicator(second)).toHaveAccessibleName(UP_TO_DATE);

        await search(page, 'moon');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['moon']);
        await expect(indicator(second)).toHaveAccessibleName(UP_TO_DATE);
        const pushed = syncServer.requests.filter(request => request.method === 'POST');
        expect(pushed.reduce((sum, request) => sum + request.changes, 0)).toBe(1);
        await second.close();
    });

    test("QA 2026-12-04 BUG 1, FR-009, FR-019: a page that does not lead still brings other devices' changes within 5 s of returning to it or opening", async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        // The first page takes the leadership and keeps it, in the background, on a page without the search field.
        await page.goto('/privacy');
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        const follower = await page.context().newPage();
        await openSearch(follower);
        await expect(indicator(follower)).toHaveAccessibleName(UP_TO_DATE);
        await sendToBackground(page);
        const suggested = async (): Promise<string[]> => {
            await field(follower).click();
            const shown = await suggestions(follower).allTextContents();
            await field(follower).press('Escape');
            return shown.map(text => text.trim()).sort();
        };

        // Another device of the account sends a phrase; this browser makes no change of its own.
        syncServer.seedPhrase(EMAIL, 'follower two');
        const returned = Date.now();
        await returnTo(follower);
        await expect.poll(suggested, { timeout: 5_000 }).toEqual(['follower two']);
        expect(Date.now() - returned).toBeLessThan(5_000);

        syncServer.seedPhrase(EMAIL, 'follower three');
        const opened = Date.now();
        await follower.reload();
        await expect.poll(suggested, { timeout: 5_000 }).toEqual(['follower three', 'follower two']);
        expect(Date.now() - opened).toBeLessThan(5_000);
        expect(syncServer.requests.filter(request => request.method === 'POST')).toEqual([]);
        await follower.close();
    });

    test("FR-010 (changed 2026-12-04), FR-019: a leading page with its suggestions open holds back only its own list; the other pages show other devices' changes within 5 s", async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        syncServer.seedPhrase(EMAIL, 'venus');
        // The first page leads; its user opened the suggestions and left them open.
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        const follower = await page.context().newPage();
        await openSearch(follower);
        await expect(indicator(follower)).toHaveAccessibleName(UP_TO_DATE);
        await field(page).click();
        await expect(suggestions(page)).toHaveText(['venus']);
        const shown = async (on: typeof page): Promise<string[]> =>
            (await suggestions(on).allTextContents()).map(text => text.trim()).sort();
        const suggested = async (): Promise<string[]> => {
            await field(follower).click();
            const listed = await shown(follower);
            await field(follower).press('Escape');
            return listed;
        };

        // Another device of the account sends a phrase; the follower returns and asks the leader to sync.
        syncServer.seedPhrase(EMAIL, 'mars');
        const returned = Date.now();
        await returnTo(follower);
        await expect.poll(suggested, { timeout: 5_000 }).toEqual(['mars', 'venus']);
        expect(Date.now() - returned).toBeLessThan(5_000);

        // The leader's open list did not change under its user; it shows the phrase once it closes.
        expect(await shown(page)).toEqual(['venus']);
        await field(page).press('Escape');
        await expect(suggestions(page)).toHaveCount(0);
        await field(page).click();
        await expect.poll(() => shown(page)).toEqual(['mars', 'venus']);
        await follower.close();
    });

    test('FR-026 (re-review 2026-12-05): a record this version cannot read is skipped; the rest arrives and sync stays up to date', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        syncServer.seedPhrase(EMAIL, 'venus');
        // Stored before the 200-character bound on ids: this version cannot read it.
        syncServer.seedImage(EMAIL, 'x'.repeat(250));
        syncServer.seedPhrase(EMAIL, 'mars');
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await expect.poll(() => storedPhrases(page)).toEqual(['mars', 'venus']);
        const cursor = (): Promise<unknown> =>
            page.evaluate(
                (key: string) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { cursor?: unknown }).cursor,
                SYNC_KEY,
            );
        await expect.poll(cursor).toBe(3);
    });

    test('QA 2026-12-04 BUG 3, FR-027: the first image that does not fit the quota is told once, on the page the user works on', async ({
        page,
        account,
        syncServer,
        browser,
        baseURL,
    }) => {
        signedIn(account);
        syncServer.quotaLimit = 1;
        // Another device fills the account's one image slot.
        const other = await openDevice(browser, syncServer, baseURL);
        await openSearch(other.page);
        await drawTriangle(other.page, 1);
        await expect.poll(() => syncServer.polygons(EMAIL)).toHaveLength(1);
        await other.context.close();

        // The leading page is in the background; the user draws on another page of the same profile.
        await page.goto('/privacy');
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await sendToBackground(page);
        const front = await page.context().newPage();
        await openSearch(front);
        await expect(indicator(front)).toHaveAccessibleName(UP_TO_DATE);

        // The account is full: the first image this browser annotates does not fit.
        await drawTriangle(front);
        const notice = front.getByText(
            'An image did not fit in your account (500 images); its polygons wait on this device.',
        );
        await expect(notice).toBeVisible();
        await expect(indicator(front)).toHaveAccessibleName('Sync: Waiting — over the quota');
        await expect(page.getByText(/did not fit in your account/)).toHaveCount(0);

        // Once: the same page, reloaded, does not say it again while the image waits.
        await front.reload();
        await expect(indicator(front)).toHaveAccessibleName('Sync: Waiting — over the quota');
        await front.waitForTimeout(1_500);
        await expect(front.getByText(/did not fit in your account/)).toHaveCount(0);
        await front.close();
    });

    test('FR-021, FR-022, SC-010, User Story 6: signing out warns about changes not sent; waiting keeps the session; signing out leaves nothing', async ({
        page,
        account,
        sync,
    }) => {
        signedIn(account);
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        sync.failAll(503);
        await search(page, 'moon');
        await expect.poll(() => outboxSize(page)).toBe(1);

        await signOutFromMenu(page);
        const warning = page.getByRole('dialog', { name: 'Changes not sent yet' });
        await expect(warning).toContainText('1 change has not reached your account yet. Signing out now loses them.');
        // The choice that keeps the changes is the default (FR-022).
        await expect(warning.getByRole('button', { name: 'Wait for them' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(warning).toBeHidden();
        await expect(page.getByRole('banner').getByRole('button', { name: /^Account:/ })).toHaveAccessibleName(
            `Account: signed in as ${EMAIL}`,
        );

        await signOutFromMenu(page);
        await page.getByRole('dialog').getByRole('button', { name: 'Sign out anyway' }).click();
        await expect(page.getByRole('banner').getByRole('button', { name: /^Account:/ })).toHaveAccessibleName(
            'Account: not signed in',
        );
        await expect.poll(() => syncKeys(page)).toEqual([]);
        await field(page).click();
        await expect(suggestions(page)).toHaveCount(0);
        await expect(indicator(page)).toHaveCount(0);
    });

    test("QA 2026-12-05 BUG 2, FR-021, SC-010: signing out in one page empties another page's open suggestion list at once", async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        syncServer.seedPhrase(EMAIL, 'secret one');
        syncServer.seedPhrase(EMAIL, 'secret two');
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await expect.poll(() => storedPhrases(page)).toEqual(['secret one', 'secret two']);
        // The other page's user has the suggestions open, and leaves them open.
        const other = await page.context().newPage();
        await openSearch(other);
        await field(other).click();
        await expect(suggestions(other)).toHaveCount(2);

        await signOutFromMenu(page);
        await expect(accountButton(other)).toHaveAccessibleName('Account: not signed in');
        await expect(suggestions(other)).toHaveCount(0);
        await expect(field(other)).toBeFocused();
        await field(other).press('s');
        await expect(suggestions(other)).toHaveCount(0);
        await other.close();
    });

    test('FR-017 (changed 2026-12-04): an expired session hides the copy and keeps the waiting changes; signing in again brings it back and sends them', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        account.loseSession('auth.session-expired');
        await search(page, 'moon');
        await expect(indicator(page)).toHaveAccessibleName('Sync: Sync paused — sign in again');
        expect(await outboxSize(page)).toBe(1);
        // Hidden, not removed: whoever uses the browser meanwhile neither sees the copy nor adds to it.
        await expect.poll(() => storedPhrases(page)).toEqual([]);

        await indicator(page).click();
        await page.getByRole('region', { name: 'Sync' }).getByRole('link', { name: 'Sign in again' }).click();
        await page.getByLabel('Email').fill(EMAIL);
        await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['moon']);
        await expect.poll(() => outboxSize(page)).toBe(0);
        await expect.poll(() => storedPhrases(page)).toEqual(['moon']);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
    });

    test('FR-018, SC-010: another account signing in over a copy left behind is warned first, and never receives it', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        account.addAccount(OTHER_EMAIL, PASSWORD);
        await openSearch(page);
        await search(page, 'moon');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['moon']);
        // The session ends without a sign-out; the copy stays on the device, hidden (FR-017).
        account.loseSession('auth.session-expired');
        await returnTo(page);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Sync paused — sign in again');

        await signInWithForm(page, OTHER_EMAIL);
        const question = page.getByRole('dialog', { name: "Another account's data" });
        await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await question.getByRole('button', { name: 'Continue' }).click();
        await expect.poll(() => storedPhrases(page)).toEqual([]);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        expect(syncServer.phrases(OTHER_EMAIL)).toEqual([]);
    });

    test('QA 2026-12-05 BUG 1, FR-005, FR-017, FR-018, FR-019: another account signing in on one of three pages is asked about once, there, and gets what was made meanwhile', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        account.addAccount(OTHER_EMAIL, PASSWORD);
        // The first page leads, in the background; the user works on the second; a third is open, also behind.
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        const tab = await page.context().newPage();
        const third = await page.context().newPage();
        await openSearch(tab);
        await openSearch(third);
        await expect(indicator(tab)).toHaveAccessibleName(UP_TO_DATE);
        await sendToBackground(page);
        await sendToBackground(third);
        await search(tab, 'moon');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['moon']);

        // The session ends without a sign-out: the copy is hidden (FR-017); work goes on without an account.
        account.loseSession('auth.session-expired');
        await returnTo(tab);
        await expect(indicator(tab)).toHaveAccessibleName('Sync: Sync paused — sign in again');
        await search(tab, 'venus');
        await expect.poll(() => storedPhrases(tab)).toEqual(['venus']);

        await signInWithForm(tab, OTHER_EMAIL);
        const question = (on: typeof page): Locator => on.getByRole('dialog', { name: "Another account's data" });
        await expect(question(tab)).toBeVisible();
        // The other pages hear of the sign-in, and leave the question to the page where it happened.
        for (const other of [page, third]) {
            await expect(accountButton(other)).toHaveAccessibleName(`Account: signed in as ${OTHER_EMAIL}`);
            await expect(question(other)).toHaveCount(0);
        }

        await question(tab).getByRole('button', { name: 'Continue' }).click();
        await expect.poll(() => syncServer.phrases(OTHER_EMAIL)).toEqual(['venus']);
        await expect(tab.getByText('Added 1 phrase and 0 images to your account.')).toBeVisible();
        await expect.poll(() => storedPhrases(tab)).toEqual(['venus']);
        const hiddenCopy = (): Promise<unknown> =>
            tab.evaluate(
                (key: string) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { hidden?: unknown }).hidden ?? null,
                SYNC_KEY,
            );
        await expect.poll(hiddenCopy).toBeNull();
        for (const each of [page, tab, third]) {
            await expect(indicator(each)).toHaveAccessibleName(UP_TO_DATE);
            await expect(question(each)).toHaveCount(0);
        }
        expect(syncServer.phrases(EMAIL)).toEqual(['moon']);
        await third.close();
        await tab.close();
    });

    test('QA 2026-12-05 re-test 2 BUG 1, FR-005, FR-018, FR-020: another account signing in from the menu of a page that does not lead is asked about there, and the leader combines', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        account.addAccount(OTHER_EMAIL, PASSWORD);
        // The first page leads, in the background; the user works on the second, which only follows.
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        const tab = await page.context().newPage();
        await openSearch(tab);
        await expect(indicator(tab)).toHaveAccessibleName(UP_TO_DATE);
        await sendToBackground(page);

        // The leader is the page that meets the ended session; the page in front hears of it from there.
        account.loseSession('auth.session-expired');
        await returnTo(tab);
        await expect(indicator(tab)).toHaveAccessibleName('Sync: Sync paused — sign in again');
        await search(tab, 'venus');
        await expect.poll(() => storedPhrases(tab)).toEqual(['venus']);

        // Signed in through the app, without a reload: the page keeps what it heard before.
        await accountButton(tab).click();
        await tab.getByRole('menuitem', { name: 'Sign in' }).click();
        await tab.getByLabel('Email').fill(OTHER_EMAIL);
        await tab.getByLabel('Password', { exact: true }).fill(PASSWORD);
        await tab.getByRole('button', { name: 'Sign in', exact: true }).click();
        const question = (on: typeof page): Locator => on.getByRole('dialog', { name: "Another account's data" });
        await expect(question(tab)).toBeVisible();
        await expect(question(page)).toHaveCount(0);

        await question(tab).getByRole('button', { name: 'Continue' }).click();
        await expect.poll(() => syncServer.phrases(OTHER_EMAIL)).toEqual(['venus']);
        await expect(tab.getByText('Added 1 phrase and 0 images to your account.')).toBeVisible();
        for (const each of [page, tab]) {
            await expect(indicator(each)).toHaveAccessibleName(UP_TO_DATE);
        }
        expect(syncServer.phrases(EMAIL)).toEqual([]);
        await tab.close();
    });

    test('QA 2026-12-05 re-test 2 BUG 2, FR-014, FR-015, FR-020: a device two days fast syncs; a change left from before its clock was set back is refused, told and dropped; later changes still arrive', async ({
        page,
        account,
        syncServer,
        sync,
    }) => {
        const CLOCK_AHEAD_KEY = 'e2e.clock-ahead-ms';
        signedIn(account);
        // The page's clock runs ahead by what this tab's session storage says, from the first script on.
        await page.addInitScript((key: string) => {
            const ahead = Number(sessionStorage.getItem(key) ?? '0');
            if (ahead !== 0) {
                const real = Date.now.bind(Date);
                Date.now = () => real() + ahead;
            }
        }, CLOCK_AHEAD_KEY);
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);

        // Two days fast: what the device makes still reaches the account (FR-014).
        await page.evaluate((key: string) => sessionStorage.setItem(key, String(2 * 86_400_000)), CLOCK_AHEAD_KEY);
        await page.reload();
        await search(page, 'mars');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['mars']);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);

        // A change made while nothing can be sent waits, made on the fast clock.
        sync.failAll(0);
        await search(page, 'venus');
        await expect.poll(() => outboxSize(page)).toBe(1);

        // The clock is set right and the page reloaded: the account refuses that change; it leaves the queue.
        await page.evaluate((key: string) => sessionStorage.removeItem(key), CLOCK_AHEAD_KEY);
        sync.failAll(null);
        await page.reload();
        await expect(page.getByText('Your account refused 1 change; it stays only on this device.')).toBeVisible();
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await expect.poll(() => outboxSize(page)).toBe(0);
        expect(await storedPhrases(page)).toEqual(['mars', 'venus']);

        // What is made now arrives.
        await search(page, 'moon');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['mars', 'moon']);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
    });

    test('owner 2026-12-05 ("Yes, to the visible tab"), FR-015, FR-020: a refused change is told once, on the page the user works on, not on the leading page in the background', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        // The leading page is in the background.
        await page.goto('/privacy');
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await sendToBackground(page);
        // The page the user works on runs two days fast: the leader, on the right clock, sends what it makes
        // more than a day after it was made, and the account refuses it.
        const front = await page.context().newPage();
        await front.addInitScript(() => {
            const real = Date.now.bind(Date);
            Date.now = () => real() + 2 * 86_400_000;
        });
        await openSearch(front);
        await expect(indicator(front)).toHaveAccessibleName(UP_TO_DATE);

        await search(front, 'venus');
        const refused = 'Your account refused 1 change; it stays only on this device.';
        await expect(front.getByText(refused)).toBeVisible();
        await expect(page.getByText(/Your account refused/)).toHaveCount(0);
        expect(syncServer.phrases(EMAIL)).toEqual([]);

        // Once: the same page, reloaded, does not say it again.
        await front.reload();
        await expect(indicator(front)).toHaveAccessibleName(UP_TO_DATE);
        await front.waitForTimeout(1_500);
        await expect(front.getByText(/Your account refused/)).toHaveCount(0);
        await front.close();
    });

    for (const width of [360, 500]) {
        test(`QA 2026-12-05 re-test 2 BUG 3, FR-020: at ${width} px the sync panel opens whole inside the screen`, async ({
            page,
            account,
        }) => {
            // As long as the QA account's: the header gives the account the room the panel then lacks.
            signedIn(account, 'qa-sync-y6-mxaerl4skzslh6@example.test');
            await page.setViewportSize({ width, height: 740 });
            await openSearch(page);
            await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
            await indicator(page).click();
            const panel = page.getByRole('region', { name: 'Sync' });
            await expect(panel).toContainText('Up to date');
            const box = await panel.boundingBox();
            expect(box).not.toBeNull();
            expect(box?.x).toBeGreaterThanOrEqual(0);
            expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        });
    }

    test.describe('QA 2026-12-05 re-test 3 BUG (Low): the sync panel closes like a disclosure popup, at 360 px', () => {
        test.beforeEach(async ({ page, account }) => {
            signedIn(account);
            await page.setViewportSize({ width: 360, height: 740 });
            await openSearch(page);
            await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
            // The search page focuses its field once it has rendered (HANDOFF known issue): settled first.
            await expect(field(page)).toBeFocused();
        });

        test('FR-020, keyboard only: its own "Sign in again" closes it and leaves the sign-in form visible and usable', async ({
            page,
            account,
        }) => {
            account.loseSession('auth.session-expired');
            await search(page, 'moon');
            await expect(indicator(page)).toHaveAccessibleName('Sync: Sync paused — sign in again');

            await indicator(page).focus();
            await page.keyboard.press('Enter');
            const panel = page.getByRole('region', { name: 'Sync' });
            await expect(panel.getByRole('link', { name: 'Sign in again' })).toBeVisible();
            await page.keyboard.press('Tab');
            await expect(panel.getByRole('link', { name: 'Sign in again' })).toBeFocused();
            await page.keyboard.press('Enter');

            await expect(page).toHaveURL(/\/account\/sign-in/);
            await expect(panel).toHaveCount(0);
            await expect(indicator(page)).toHaveAttribute('aria-expanded', 'false');
            // A click lands on the field only when nothing covers it.
            await page.getByLabel('Email').click({ timeout: 2_000 });
            await page.keyboard.type(EMAIL);
            await expect(page.getByLabel('Email')).toHaveValue(EMAIL);
        });

        test('Escape closes it and gives focus back to the Sync button; a tap outside closes it', async ({ page }) => {
            const panel = page.getByRole('region', { name: 'Sync' });
            await indicator(page).click();
            await expect(panel).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(panel).toHaveCount(0);
            await expect(indicator(page)).toBeFocused();

            await indicator(page).click();
            await expect(panel).toBeVisible();
            await page.getByRole('main').click({ position: { x: 20, y: 400 } });
            await expect(panel).toHaveCount(0);
            await expect(indicator(page)).toHaveAttribute('aria-expanded', 'false');
        });
    });

    test('FR-024, User Story 6: an account deleted elsewhere — the device says why and removes its data', async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        await openSearch(page);
        await search(page, 'moon');
        await expect.poll(() => syncServer.phrases(EMAIL)).toEqual(['moon']);
        account.loseSession('auth.account-deleted');
        syncServer.erase(EMAIL);
        await returnTo(page);
        await expect(
            page.getByText('This account no longer exists; its data was removed from this device.'),
        ).toBeVisible();
        await expect.poll(() => syncKeys(page)).toEqual([]);
        await expect(indicator(page)).toHaveCount(0);
    });
});
