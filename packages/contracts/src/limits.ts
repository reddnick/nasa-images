// Product limits the shared schemas enforce. A module of plain constants with
// no `zod` import, so an app that needs only a number never pulls a schema
// into its bundle (`"sideEffects": false` lets the bundler skip the rest).

/** A polygon closes with at least this many vertices (polygon-editor FR-007). */
export const MIN_POLYGON_VERTICES = 3;

/** A polygon holds at most this many vertices (polygon-editor FR-011). */
export const MAX_POLYGON_VERTICES = 50;

/** The polygon colours the editor cycles through; a polygon's `colorIndex` is below it (polygon-editor FR-010). */
export const POLYGON_PALETTE_SIZE = 6;

/**
 * An image or polygon id on the wire is at most this long (sync FR-026, owner 2026-12-04): polygon ids are
 * UUIDs, image ids NASA ids, both far shorter.
 */
export const MAX_ENTITY_ID_LENGTH = 200;

/** An annotated image's title, cut to this length when it is taken from the search result (sync FR-007). */
export const MAX_IMAGE_TITLE_LENGTH = 500;

/**
 * An account holds at most this many annotated images — images with a polygon (sync FR-027). The server
 * refuses the next one; a device names the limit when it tells the user, in any tab (QA 2026-12-04).
 */
export const MAX_ANNOTATED_IMAGES = 500;

/** One push carries at most this many changes (sync plan § API contract). */
export const PUSH_MAX_CHANGES = 100;

/** A pull returns this many records when the device does not ask for a page size. */
export const PULL_DEFAULT_LIMIT = 500;

/** A pull never returns more records than this. */
export const PULL_MAX_LIMIT = 1000;

/**
 * The version of the data shapes the device and the account speak (sync FR-026): a device sends it with
 * every request, the server answers in it, and a newer one on either side stops sync with a request to
 * reload. One definition for both apps, so they move together.
 */
export const SYNC_DATA_VERSION = 1;

/**
 * How far ahead of the server's clock a synced time may be (sync FR-026, owner 2026-12-05): a day of
 * clock skew. A device whose clock runs ahead by less is never refused; a time further ahead is a 422
 * naming its field. The server checks it, since only it knows its clock.
 */
export const MAX_CLOCK_AHEAD_MS = 24 * 60 * 60 * 1000;
