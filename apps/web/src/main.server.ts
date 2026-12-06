import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from './app/app.component';
import { config } from './app/app.config.server';

/**
 * The server entry (platform/prerender, ADR-0013): the build renders the prebuilt pages with it, in a
 * Node worker, once per version. Nothing of it reaches the browser bundle.
 */
const bootstrap = (context: BootstrapContext): ReturnType<typeof bootstrapApplication> =>
    bootstrapApplication(AppComponent, config, context);

export default bootstrap;
