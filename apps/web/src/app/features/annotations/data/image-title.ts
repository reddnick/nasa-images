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
