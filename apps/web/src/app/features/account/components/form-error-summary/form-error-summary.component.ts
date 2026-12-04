import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, Component, ElementRef, inject, input, viewChild } from '@angular/core';

/** One refused field: the id of its input and what is wrong with it. */
export interface FormErrorItem {
    readonly fieldId: string;
    readonly message: string;
}

/**
 * The error summary of a form (SC-008, plan «Accessibility»): an alert that
 * takes focus once per failed submit, whose items move focus to the field
 * they name. Buttons, not
 * `#fragment` links — with `<base href="/">` a fragment would leave the page.
 */
@Component({
    selector: 'app-form-error-summary',
    template: `
        <div
            #summary
            role="alert"
            tabindex="-1"
            class="rounded-md border border-error p-3 text-sm text-on-surface outline-offset-2"
        >
            <p class="font-medium">{{ message() }}</p>
            @if (items().length > 0) {
                <ul class="mt-2 list-disc space-y-1 pl-5">
                    @for (item of items(); track item.fieldId) {
                        <li>
                            <button type="button" class="text-left underline" (click)="focusField(item.fieldId)">
                                {{ item.message }}
                            </button>
                        </li>
                    }
                </ul>
            }
        </div>
    `,
})
export class FormErrorSummaryComponent {
    readonly message = input.required<string>();
    readonly items = input<readonly FormErrorItem[]>([]);
    /**
     * Which submit this summary answers. Focus moves here when the summary appears and when the
     * attempt changes — never because its content changed while the user types (QA re-test
     * 2026-12-04: a refocus per keystroke swallowed what was typed).
     */
    readonly attempt = input(0);

    private readonly document = inject(DOCUMENT);
    private readonly summary = viewChild.required<ElementRef<HTMLElement>>('summary');

    constructor() {
        afterRenderEffect(() => {
            this.attempt();
            this.summary().nativeElement.focus();
        });
    }

    protected focusField(fieldId: string): void {
        this.document.getElementById(fieldId)?.focus();
    }
}
