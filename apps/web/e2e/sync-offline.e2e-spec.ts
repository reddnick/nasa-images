import {
    EMAIL,
    indicator,
    openSearch,
    outboxSize,
    signedIn,
    storedPhrases,
    suggestions,
} from './fixtures/sync-journeys';
import { expect, test } from './fixtures/test';

const UP_TO_DATE = 'Sync: Up to date';
const TWENTY = Array.from({ length: 20 }, (_, index) => `phrase ${String(index + 1).padStart(2, '0')}`);

test.describe('sync offline', () => {
    test('SC-003, FR-015, User Story 4: twenty changes made out of reach survive a reload and arrive once when the account is back', async ({
        page,
        account,
        sync,
        syncServer,
    }) => {
        test.setTimeout(60_000);
        signedIn(account);
        TWENTY.forEach(phrase => syncServer.seedPhrase(EMAIL, phrase));
        await openSearch(page);
        await expect.poll(() => storedPhrases(page)).toEqual(TWENTY);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);

        // The account is out of reach: every sync request fails at the connection.
        sync.failAll(0);
        for (let removed = 0; removed < TWENTY.length; removed++) {
            await suggestions(page)
                .first()
                .getByTitle(/remove/i)
                .click();
        }
        await expect.poll(() => storedPhrases(page)).toEqual([]);
        await expect.poll(() => outboxSize(page)).toBe(20);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Waiting — offline');

        await page.reload();
        await expect.poll(() => outboxSize(page)).toBe(20);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Waiting — offline');

        // The connection returns.
        sync.failAll(null);
        const back = Date.now();
        await page.context().setOffline(true);
        await page.context().setOffline(false);
        await expect.poll(() => syncServer.phrases(EMAIL), { timeout: 10_000 }).toEqual([]);
        expect(Date.now() - back).toBeLessThan(10_000);
        await expect.poll(() => outboxSize(page)).toBe(0);
        const applied = syncServer.appliedIds(EMAIL);
        expect(applied).toHaveLength(20);
        expect(applied.every(id => syncServer.appliedCount(EMAIL, id) === 1)).toBe(true);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
    });

    test('FR-020, SC-008: going offline shows "waiting — offline" within 1 s, and coming back "up to date"', async ({
        page,
        account,
    }) => {
        signedIn(account);
        await openSearch(page);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE);
        await page.context().setOffline(true);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Waiting — offline', { timeout: 1_000 });
        await page.context().setOffline(false);
        await expect(indicator(page)).toHaveAccessibleName(UP_TO_DATE, { timeout: 5_000 });
    });
});
