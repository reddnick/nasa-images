import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, ElementRef, inject, viewChild } from '@angular/core';

/**
 * The privacy policy (FR-023, SC-009), transcribed from
 * `docs/specs/auth/accounts/privacy-policy.md`: the same headings,
 * paragraphs and lists, no Markdown library and no `innerHTML` (plan
 * «Privacy policy page»). `e2e/privacy-policy.e2e-spec.ts` fails when the
 * two drift apart. Readable without an account.
 */
@Component({
    selector: 'app-privacy-policy-page',
    templateUrl: './privacy-policy.page.html',
})
export class PrivacyPolicyPage {
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

    constructor() {
        const document = inject(DOCUMENT);
        // platform/prerender FR-008: the policy is prebuilt, so a reader may have scrolled or tabbed into it
        // before the app takes over. The heading takes focus only when nothing has it, and never scrolls.
        afterNextRender(() => {
            const active = document.activeElement;
            if (active !== null && active !== document.body) return;
            this.heading().nativeElement.focus({ preventScroll: true });
        });
    }
}
