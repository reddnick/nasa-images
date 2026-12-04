import { DatePipe } from '@angular/common';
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
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';

import { AsyncStateComponent } from '../../../../shared';
import { DeleteAccountFormComponent } from '../../components/delete-account-form/delete-account-form.component';
import { fieldMessage, retryCountdown } from '../../components/form-feedback';
import { PasswordFieldComponent } from '../../components/password-field/password-field.component';
import { ACCOUNT_MESSAGES } from '../../data/account-messages';
import { DeletionConfirmation } from '../../data/account.models';
import { currentPasswordValidator, newPasswordValidator } from '../../data/account.validators';
import { accountActions } from '../../state/account.actions';
import { OperationName } from '../../state/account.reducer';
import { selectAccountPageView, selectChangePassword } from '../../state/account.selectors';

const FIELD_IDS = { currentPassword: 'change-current-password', newPassword: 'change-new-password' } as const;
const PAGE_OPERATIONS: readonly OperationName[] = ['signOut', 'signOutOthers', 'changePassword', 'deleteAccount'];

/**
 * The account area at `/account` (owner question 1): the email this device
 * is signed in with (FR-009), sign-out (FR-010), every other device
 * (FR-013), the password (FR-015), deletion (FR-016, FR-017) and the policy
 * link (FR-023). Each
 * section shows its own busy, error and done state.
 */
@Component({
    selector: 'app-account-page',
    imports: [
        DatePipe,
        ReactiveFormsModule,
        RouterLink,
        MatButton,
        AsyncStateComponent,
        PasswordFieldComponent,
        DeleteAccountFormComponent,
    ],
    templateUrl: './account.page.html',
})
export class AccountPage {
    private readonly store = inject(Store);
    private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

    protected readonly messages = ACCOUNT_MESSAGES;
    protected readonly ids = FIELD_IDS;
    protected readonly view = this.store.selectSignal(selectAccountPageView);
    private readonly changeOperation = this.store.selectSignal(selectChangePassword);

    protected readonly passwordForm = new FormGroup({
        currentPassword: new FormControl('', { nonNullable: true, validators: [currentPasswordValidator] }),
        newPassword: new FormControl('', { nonNullable: true, validators: [newPasswordValidator] }),
    });
    private readonly isPasswordSubmitted = signal(false);
    private readonly passwordValue = toSignal(this.passwordForm.valueChanges, {
        initialValue: this.passwordForm.getRawValue(),
    });

    protected readonly changeSecondsLeft = retryCountdown(this.changeOperation);
    protected readonly currentPasswordError = computed(() => {
        this.passwordValue();
        const operation = this.changeOperation();
        if (operation.status === 'failed' && operation.error.reason === 'wrong-password')
            return operation.error.message;
        return fieldMessage(
            this.isPasswordSubmitted(),
            this.passwordForm.controls.currentPassword.errors,
            operation,
            'currentPassword',
        );
    });
    protected readonly newPasswordError = computed(() => {
        this.passwordValue();
        return fieldMessage(
            this.isPasswordSubmitted(),
            this.passwordForm.controls.newPassword.errors,
            this.changeOperation(),
            'newPassword',
        );
    });

    constructor() {
        afterNextRender(() => this.heading()?.nativeElement.focus());
        effect(() => {
            const operation = this.changeOperation();
            if (operation.status === 'succeeded') {
                // The form clears once the change is done; the confirmation line stays.
                this.passwordForm.reset();
                this.isPasswordSubmitted.set(false);
            } else if (operation.status === 'failed' && operation.error.reason === 'wrong-password') {
                this.passwordForm.controls.currentPassword.reset('');
                this.isPasswordSubmitted.set(false);
            }
        });
        inject(DestroyRef).onDestroy(() => {
            for (const operation of PAGE_OPERATIONS) this.store.dispatch(accountActions.operationReset({ operation }));
        });
    }

    protected retry(): void {
        this.store.dispatch(accountActions.sessionCheckRequested());
    }

    protected signOut(): void {
        this.store.dispatch(accountActions.signOutRequested());
    }

    protected signOutOthers(): void {
        this.store.dispatch(accountActions.signOutOthersRequested());
    }

    /** FR-016, FR-017 */
    protected deleteAccount(confirmation: DeletionConfirmation): void {
        this.store.dispatch(accountActions.deletionSubmitted({ confirmation }));
    }

    protected changePassword(): void {
        if (this.changeOperation().status === 'pending' || this.changeSecondsLeft() > 0) return;
        this.isPasswordSubmitted.set(true);
        if (this.passwordForm.invalid) {
            this.store.dispatch(accountActions.operationReset({ operation: 'changePassword' }));
            return;
        }
        const { currentPassword, newPassword } = this.passwordForm.getRawValue();
        this.store.dispatch(accountActions.passwordChangeSubmitted({ currentPassword, newPassword }));
    }
}
