/** The account as the API sends it (FR-021: no name, no profile, no tracking). */
export interface AccountDto {
    readonly id: string;
    readonly email: string;
    readonly createdAt: string;
    readonly lastSignInAt: string;
}

/**
 * The account as the app keeps it. Times stay ISO strings — the store holds
 * only serialisable data (ADR-0002) — and are formatted by `DatePipe`.
 */
export interface Account {
    readonly id: string;
    readonly email: string;
    readonly createdAt: string;
    readonly lastSignInAt: string;
}

export interface Credentials {
    readonly email: string;
    readonly password: string;
}

export interface PasswordChange {
    readonly currentPassword: string;
    readonly newPassword: string;
}

/** How a deletion is confirmed (FR-016, FR-017) — the API's discriminated body. */
export type DeletionConfirmation =
    | { readonly confirmation: 'password'; readonly password: string }
    | { readonly confirmation: 'email'; readonly email: string };
