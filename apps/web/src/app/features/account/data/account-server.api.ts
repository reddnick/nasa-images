import { Injectable } from '@angular/core';
import { NEVER, Observable } from 'rxjs';

import { AccountApi } from './account.api';
import { Account } from './account.models';

/**
 * Server only (platform/prerender Q3, FR-014): while a page is built, the session check never answers —
 * no request, no timer, nothing for the render to wait on — so the prebuilt header shows the neutral
 * "Checking sign-in" for every visitor. The browser asks the real API as before (FR-016).
 */
@Injectable()
export class AccountServerApi extends AccountApi {
    override me(): Observable<Account> {
        return NEVER;
    }
}
