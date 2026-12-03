import { test as base } from '@playwright/test';

import { AccountMock, mockAccount } from './account';

export { expect } from '@playwright/test';
export type { Locator, Page } from '@playwright/test';

/**
 * The `test` every e2e spec uses: the account API is mocked for the whole
 * browser context, signed out by default, so a spec that never touches the
 * account still gets an answer to the start-up session check instead of a
 * missing API (auth/accounts plan «Verification (web)»).
 */
export const test = base.extend<{ account: AccountMock }>({
    account: [
        async ({ context }, use) => {
            await use(await mockAccount(context));
        },
        { auto: true },
    ],
});
