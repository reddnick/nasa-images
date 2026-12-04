import { test as base } from '@playwright/test';

import { AccountMock, mockAccount } from './account';
import { createSyncServer, mockSync, SyncMock, SyncServer } from './sync-api';

export { expect } from '@playwright/test';
export type { Locator, Page } from '@playwright/test';

/**
 * The `test` every e2e spec uses: the account API is mocked for the whole
 * browser context, signed out by default, so a spec that never touches the
 * account still gets an answer to the start-up session check instead of a
 * missing API (auth/accounts plan «Verification (web)»). The sync routes are
 * answered by a stateful fake behind that account's session (sync plan
 * «Verification»); a test opens a second device on the same `syncServer`.
 */
export const test = base.extend<{ account: AccountMock; syncServer: SyncServer; sync: SyncMock }>({
    account: [
        async ({ context }, use) => {
            await use(await mockAccount(context));
        },
        { auto: true },
    ],
    syncServer: [
        // eslint-disable-next-line no-empty-pattern
        async ({}, use) => {
            await use(createSyncServer());
        },
        { auto: true },
    ],
    sync: [
        async ({ context, account, syncServer }, use) => {
            await use(await mockSync(context, account, syncServer));
        },
        { auto: true },
    ],
});
