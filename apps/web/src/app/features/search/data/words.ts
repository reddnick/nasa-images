const WORD = /[\p{L}\p{N}]+/gu;

/** FR-008: the words of a phrase — runs of letters or digits, lower-cased; punctuation and symbols separate, never count. */
export function splitWords(text: string): string[] {
    return text.toLowerCase().match(WORD) ?? [];
}
