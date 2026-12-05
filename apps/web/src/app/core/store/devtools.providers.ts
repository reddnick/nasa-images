import { EnvironmentProviders } from '@angular/core';
import { provideStoreDevtools } from '@ngrx/store-devtools';

import { redactSecrets } from './devtools-sanitizer';

/**
 * Redux devtools for dev builds only. `ngDevMode` is replaced by `false` in a
 * production build, so this branch and the whole `@ngrx/store-devtools`
 * package (about 15 kB raw) drop out of `main`; a runtime `isDevMode()` check
 * would keep the code and let the extension connect in production. The
 * sanitizer redacts every password before an action reaches the extension
 * (auth/accounts FR-018).
 */
export function provideDevtools(): EnvironmentProviders[] {
    // The dev branch must be the `if` body: a branch the bundler sees as constant-false is dropped
    // with its imports, while code after an early `return []` would keep the package.
    if (typeof ngDevMode === 'undefined' || ngDevMode) {
        return [
            provideStoreDevtools({
                maxAge: 50,
                connectInZone: false,
                actionSanitizer: redactSecrets,
            }),
        ];
    }
    return [];
}
