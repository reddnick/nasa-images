import { Component, input, output } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';

import { UpdateNotice } from '../../state/platform.selectors';

/**
 * FR-014, FR-015: the non-modal "New version — Reload" bar at the bottom of the window (the shell places it
 * there, over the page, so it moves nothing; QA 2026-12-06 re-test BUG 2), with a dismiss button; while
 * the switch waits for the user to finish, it says so. Never a dialog. Wraps at 360 px. Presentational.
 */
@Component({
    selector: 'app-update-notice',
    imports: [MatButton, MatIconButton],
    templateUrl: './update-notice.component.html',
})
export class UpdateNoticeComponent {
    readonly notice = input.required<UpdateNotice | null>();
    readonly reload = output<void>();
    readonly dismiss = output<void>();
}
