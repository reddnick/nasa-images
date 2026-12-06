import { createActionGroup, emptyProps, props } from '@ngrx/store';

/** Why a tab switches to the newest version (FR-014, FR-016; plan «Platform › Updates»). */
export type SwitchReason = 'reload' | 'other-tab' | 'unrecoverable';

/** Events of the platform domain (ADR-0002): connection, versions and the switch between them. */
export const platformActions = createActionGroup({
    source: 'Platform',
    events: {
        /** FR-020: whether this browser runs the app's worker (`SwUpdate.isEnabled`). */
        Started: props<{ isSupported: boolean }>(),
        /** FR-019: the browser's `online` / `offline` belief changed. */
        'Connection Changed': props<{ online: boolean }>(),
        /** FR-014: a new version is downloaded and ready; `version` is the worker's hash. */
        'Version Ready': props<{ version: string }>(),
        /** QA 2026-12-06 BUG 3: a check found nothing new — the server serves `version`, already on the device. */
        'Version Served': props<{ version: string }>(),
        /** FR-014: the ready version is one whose notice was dismissed before — no notice. */
        'Version Already Dismissed': props<{ version: string }>(),
        /** FR-014: the user closed the notice. */
        'Notice Dismissed': emptyProps(),
        /** FR-014: another tab closed the notice of `version`. */
        'Notice Dismissed Elsewhere': props<{ version: string }>(),
        /** FR-014: the user clicked Reload. */
        'Reload Clicked': emptyProps(),
        /** FR-016: another tab applied a newer version, or the worker's version is broken. */
        'Switch Requested': props<{ reason: Exclude<SwitchReason, 'reload'> }>(),
    },
});
