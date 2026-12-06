const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** PWA FR-009: "Saved 2 hours ago" — when a list shown from saved results was fetched. */
export function savedAgo(savedAt: number, now: number): string {
    const elapsed = Math.max(0, now - savedAt);
    if (elapsed < MINUTE) return 'Saved just now';
    if (elapsed < HOUR) return `Saved ${RELATIVE.format(-Math.floor(elapsed / MINUTE), 'minute')}`;
    if (elapsed < DAY) return `Saved ${RELATIVE.format(-Math.floor(elapsed / HOUR), 'hour')}`;
    return `Saved ${RELATIVE.format(-Math.floor(elapsed / DAY), 'day')}`;
}
