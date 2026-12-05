// Product rules of docs/specs/sync/user-data — constants, not env (plan § Constants).
import { MAX_ANNOTATED_IMAGES, SYNC_DATA_VERSION } from '@nasa-search/contracts';

/**
 * The wire limits live once in `@nasa-search/contracts`, whose schemas
 * enforce them; the API re-exports them so the device and the account can
 * never disagree on a limit (T400).
 */
export {
    MAX_IMAGE_TITLE_LENGTH,
    MAX_POLYGON_VERTICES,
    MIN_POLYGON_VERTICES,
    PULL_DEFAULT_LIMIT,
    PULL_MAX_LIMIT,
    PUSH_MAX_CHANGES,
} from '@nasa-search/contracts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** FR-026: the version of the data shapes this server speaks — the contracts', shared with the web app. */
export { SYNC_DATA_VERSION };

/** FR-026: the oldest device data version this server still answers; older ones must reload. */
export const SYNC_OLDEST_DATA_VERSION = 1;

/** The data versions the server speaks and still answers (FR-026); injectable so tests can move them. */
export interface SyncDataVersions {
    readonly current: number;
    readonly oldest: number;
}

/** Injection token of the `SyncDataVersions`. */
export const SYNC_DATA_VERSIONS = Symbol('SYNC_DATA_VERSIONS');

/** Security review of the API half, 2026-12-04: pushes are counted per account over this sliding window. */
export const SYNC_PUSH_WINDOW_MS = 60_000;

/** Injection token of the pushes one account may make per window — `SYNC_PUSHES_PER_MINUTE` (env). */
export const SYNC_PUSH_LIMIT = Symbol('SYNC_PUSH_LIMIT');

export const DEFAULT_SYNC_DATA_VERSIONS: SyncDataVersions = {
    current: SYNC_DATA_VERSION,
    oldest: SYNC_OLDEST_DATA_VERSION,
};

/** FR-006 (query-history FR-004): the account keeps at most this many phrases. */
export const MAX_PHRASES = 100;

/** FR-006 (polygon-editor FR-011): an image holds at most this many polygons. */
export const MAX_POLYGONS_PER_IMAGE = 20;

/** FR-027: an account holds at most this many annotated images (images with a polygon); shared with the web. */
export { MAX_ANNOTATED_IMAGES };

/** FR-015 (ADR-0009): a change id is answered from its receipt for this long. */
export const RECEIPT_TTL_MS = 90 * DAY_MS;

/** Receipts older than `RECEIPT_TTL_MS` are swept this often. */
export const RECEIPT_SWEEP_INTERVAL_MS = HOUR_MS;
