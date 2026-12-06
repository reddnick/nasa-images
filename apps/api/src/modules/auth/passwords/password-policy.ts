import { COMMON_PASSWORDS } from './common-passwords.js';
import { onLatinKeys } from './latin-keys.js';

/**
 * FR-003: a password from the common lists, compared without regard to letter
 * case, is refused. The list keeps a Cyrillic password as its keys on a Latin
 * layout (changed 2026-12-06), so a Cyrillic password is looked up that way
 * too. The length rules are the schema's.
 */
export function isCommonPassword(password: string): boolean {
    const typed = password.normalize('NFKC').toLowerCase();
    if (COMMON_PASSWORDS.has(typed)) return true;
    const onLatin = onLatinKeys(typed);
    return onLatin !== null && onLatin !== typed && COMMON_PASSWORDS.has(onLatin);
}
