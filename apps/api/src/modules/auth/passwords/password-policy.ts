import { COMMON_PASSWORDS } from './common-passwords.js';

/**
 * FR-003: a password that is one of the 10 000 most common, compared without
 * regard to letter case, is refused. The length rules are the schema's.
 */
export function isCommonPassword(password: string): boolean {
    return COMMON_PASSWORDS.has(password.normalize('NFKC').toLowerCase());
}
