import { afterNextRender, Component, input, output, viewChild } from '@angular/core';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { RouterLink } from '@angular/router';

import { AccountHeader } from '../../state/account.selectors';

/**
 * The real account menu — trigger and Material menu panel — loaded the first
 * time the header's button is used (review finding 5: `MatMenu` and the CDK
 * overlay stay out of the initial bundle). It is created by that use, so it
 * opens at once: focus moves to the first item, and on close Material gives
 * it back to this trigger, which has taken the placeholder's place.
 */
@Component({
    selector: 'app-account-menu-panel',
    imports: [MatMenu, MatMenuItem, MatMenuTrigger, RouterLink],
    templateUrl: './account-menu-panel.component.html',
})
export class AccountMenuPanelComponent {
    readonly header = input.required<AccountHeader>();
    /** PWA FR-024: offline, an unavailable session may be signed out on the device. */
    readonly offline = input(false);
    readonly label = input.required<string>();
    readonly text = input.required<string>();
    readonly signOut = output<void>();
    readonly retry = output<void>();

    private readonly trigger = viewChild.required<MatMenuTrigger>('trigger');

    constructor() {
        afterNextRender(() => this.trigger().openMenu());
    }
}
