import { InjectionToken } from '@angular/core';

import { environment } from '../../../environments/environment';

/** Base URL of the NASA Image and Video Library search API (ADR-0003). */
export const NASA_API_BASE_URL = new InjectionToken<string>('NASA_API_BASE_URL', {
    providedIn: 'root',
    factory: () => environment.nasaApiBaseUrl,
});
