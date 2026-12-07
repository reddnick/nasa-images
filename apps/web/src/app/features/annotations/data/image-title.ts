import { MAX_IMAGE_TITLE_LENGTH } from './annotations.schemas';

/**
 * The search result's title as an annotated image keeps it (sync FR-007: the
 * name the sync messages use): trimmed and cut to the length the account
 * accepts (FR-026); a blank title is no title.
 */
export function toImageTitle(raw: string): string | undefined {
    const title = raw.trim().slice(0, MAX_IMAGE_TITLE_LENGTH);
    return title.length > 0 ? title : undefined;
}

/**
 * A stored title as it may be shown: `undefined` when there is none — or only whitespace, from older data
 * or another device (annotated-images FR-008, QA 2026-12-07 BUG 2).
 */
export function knownTitle(title: string | undefined): string | undefined {
    return title === undefined ? undefined : toImageTitle(title);
}
