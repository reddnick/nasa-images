import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';

import { AppBuild } from '../../../../core/config/app-version.token';

/** FR-018: the footer line saying which build of the app runs — "Version <id> · <date>". Presentational. */
@Component({
    selector: 'app-app-version',
    imports: [DatePipe],
    template: `<p class="text-xs text-on-surface-variant">
        Version {{ build().id }}
        @if (isRelease()) {
            · {{ build().builtAt | date: 'mediumDate' : 'UTC' }}
        }
    </p>`,
})
export class AppVersionComponent {
    readonly build = input.required<AppBuild>();
    /** A development build has no meaningful date. */
    protected readonly isRelease = computed(() => this.build().id !== 'dev');
}
