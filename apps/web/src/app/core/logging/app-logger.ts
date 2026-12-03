import { Injectable } from '@angular/core';

/**
 * The one place that writes to the console, so a data-quality signal (a
 * dropped NASA item, a failed announcement) is never silent and never
 * carries a raw payload. Nothing leaves the browser; a telemetry sink
 * would replace the two methods, not their callers.
 */
@Injectable({ providedIn: 'root' })
export class AppLogger {
    warn(message: string, context: Readonly<Record<string, unknown>> = {}): void {
        console.warn(`[nasa-image-search] ${message}`, context);
    }

    error(message: string, context: Readonly<Record<string, unknown>> = {}): void {
        console.error(`[nasa-image-search] ${message}`, context);
    }
}
