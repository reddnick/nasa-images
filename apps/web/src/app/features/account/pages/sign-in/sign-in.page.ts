import {
    afterNextRender,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';

import { ForgottenPasswordNoteComponent } from '../../components/forgotten-password-note/forgotten-password-note.component';
import { FormErrorSummaryComponent } from '../../components/form-error-summary/form-error-summary.component';
import { fieldMessage, FormSummary, retryCountdown } from '../../components/form-feedback';
import { PasswordFieldComponent } from '../../components/password-field/password-field.component';
import { ACCOUNT_MESSAGES } from '../../data/account-messages';
import { currentPasswordValidator, emailValidator } from '../../data/account.validators';
import { accountActions } from '../../state/account.actions';
import { selectSignInView } from '../../state/account.selectors';

const FIELD_IDS = { email: 'sign-in-email', password: 'sign-in-password' } as const;

/**
 * Sign in (FR-007, FR-011, FR-012, FR-014, FR-019, FR-022): its own route,
 * linked to sign-up (owner question 3). The page forwards the form to the
 * store; the effect calls the API and navigates on success.
 */
@Component({
    selector: 'app-sign-in-page',
    imports: [
        ReactiveFormsModule,
        RouterLink,
        MatButton,
        MatFormField,
        MatLabel,
        MatInput,
        MatError,
        MatProgressSpinner,
        PasswordFieldComponent,
        ForgottenPasswordNoteComponent,
        FormErrorSummaryComponent,
    ],
    templateUrl: './sign-in.page.html',
})
export class SignInPage {
    private readonly store = inject(Store);
    // Raw and untrusted: it is checked by safeReturnUrl in the navigate effect, the only place it is used.
    private readonly returnUrl = inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl');
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

    protected readonly ids = FIELD_IDS;
    protected readonly view = this.store.selectSignal(selectSignInView);
    protected readonly form = new FormGroup({
        email: new FormControl('', { nonNullable: true, validators: [emailValidator] }),
        password: new FormControl('', { nonNullable: true, validators: [currentPasswordValidator] }),
    });

    private readonly isSubmitted = signal(false);
    /** Re-derives the messages as the user corrects the fields after a submit. */
    private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

    protected readonly isPending = computed(() => this.view().operation.status === 'pending');
    protected readonly secondsLeft = retryCountdown(computed(() => this.view().operation));
    protected readonly emailError = computed(() => {
        this.value();
        return fieldMessage(this.isSubmitted(), this.form.controls.email.errors, this.view().operation, 'email');
    });
    protected readonly passwordError = computed(() => {
        this.value();
        return fieldMessage(this.isSubmitted(), this.form.controls.password.errors, this.view().operation, 'password');
    });
    protected readonly emailState: ErrorStateMatcher = { isErrorState: () => this.emailError() !== null };

    /** One per submit: the summary takes focus once for each (SC-008), not on every keystroke. */
    protected readonly submitAttempt = signal(0);
    /**
     * The client-side errors as they were at submit (QA re-test 2026-12-04): a summary that followed
     * every keystroke re-took focus and swallowed what the user typed. Field errors stay live.
     */
    private readonly clientSummary = signal<FormSummary | null>(null);

    protected readonly summary = computed((): FormSummary | null => {
        const client = this.clientSummary();
        if (client) return client;
        const operation = this.view().operation;
        if (operation.status !== 'failed') return null;
        return {
            message: operation.error.message,
            items: operation.error.fieldIssues.flatMap(issue =>
                issue.field === 'email' || issue.field === 'password'
                    ? [{ fieldId: FIELD_IDS[issue.field], message: issue.message }]
                    : [],
            ),
        };
    });

    constructor() {
        afterNextRender(() => this.heading().nativeElement.focus());
        // FR-012: a refused password is cleared; the email stays to fix and resend.
        effect(() => {
            const operation = this.view().operation;
            if (operation.status === 'failed' && operation.error.reason === 'invalid-credentials') {
                this.form.controls.password.reset('');
                // The emptied field is not a new client error: the server's answer stays the message.
                this.isSubmitted.set(false);
            }
        });
        inject(DestroyRef).onDestroy(() => this.store.dispatch(accountActions.operationReset({ operation: 'signIn' })));
    }

    protected submit(): void {
        if (this.isPending() || this.secondsLeft() > 0) return;
        this.isSubmitted.set(true);
        this.submitAttempt.update(attempt => attempt + 1);
        this.clientSummary.set(this.form.invalid ? this.clientErrors() : null);
        if (this.form.invalid) {
            this.store.dispatch(accountActions.operationReset({ operation: 'signIn' }));
            return;
        }
        const { email, password } = this.form.getRawValue();
        this.store.dispatch(accountActions.signInSubmitted({ email, password, returnUrl: this.returnUrl }));
    }

    private clientErrors(): FormSummary {
        const email = this.emailError();
        const password = this.passwordError();
        return {
            message: ACCOUNT_MESSAGES.invalidForm,
            items: [
                ...(email ? [{ fieldId: FIELD_IDS.email, message: email }] : []),
                ...(password ? [{ fieldId: FIELD_IDS.password, message: password }] : []),
            ],
        };
    }

    protected cancel(): void {
        this.store.dispatch(accountActions.signInCancelled());
    }
}
