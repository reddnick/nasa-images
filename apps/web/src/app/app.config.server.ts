import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, ErrorHandler, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';

import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { ServerErrorHandler } from './core/error/server-error-handler';
import { noNetworkInterceptor } from './core/http/no-network.interceptor';
import { ACCOUNT_SERVER_PROVIDERS } from './features/account';

/**
 * The browser's config plus what only the build-time render needs (platform/prerender plan «Build and
 * server rendering», «Start-up code on the server», Q3): a page built once for every visitor never asks
 * who is signed in, never touches the network, and any error fails the build.
 */
const serverConfig: ApplicationConfig = {
    providers: [
        provideServerRendering(withRoutes(serverRoutes)),
        ACCOUNT_SERVER_PROVIDERS,
        // Added to the browser's interceptors (the list is multi). `withFetch` again, so the server keeps
        // the fetch backend the browser config chose.
        provideHttpClient(withFetch(), withInterceptors([noNetworkInterceptor])),
        { provide: ErrorHandler, useClass: ServerErrorHandler },
    ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
