import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';
import {
    ATTEMPT_RECORD_TTL_MS,
    ATTEMPT_SWEEP_INTERVAL_MS,
    EMAIL_PAUSE_BASE_MS,
    EMAIL_PAUSE_MAX_MS,
    EMAIL_PAUSE_RESET_MS,
    SOURCE_FAILED_SIGN_INS_LIMIT,
    SOURCE_FAILED_SIGN_INS_WINDOW_MS,
    SOURCE_SIGN_UPS_LIMIT,
    SOURCE_SIGN_UPS_WINDOW_MS,
} from '../auth.constants.js';

export type LimitDecision = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterMs: number };

const ALLOWED: LimitDecision = { allowed: true };

/** A check already running for the email: ask the client to come back in a second. */
const IN_FLIGHT_RETRY_MS = 1000;

interface EmailRecord {
    failures: number;
    lastFailureAt: number;
    isInFlight: boolean;
}

/**
 * The attempt limits of FR-011, in process memory. Records are keyed by the
 * normalised email (whether or not it is registered — FR-019) and by the
 * request's source address, and erased within an hour of their last attempt
 * (FR-024). A restart forgets them (plan «Edge cases & security»).
 */
@Injectable()
export class AttemptLimiter implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(AttemptLimiter.name);
    private readonly emails = new Map<string, EmailRecord>();
    private readonly failedSignIns = new Map<string, number[]>();
    private readonly signUps = new Map<string, number[]>();
    private sweepTimer: NodeJS.Timeout | undefined;

    constructor(private readonly clock: Clock) {}

    onModuleInit(): void {
        this.sweepTimer = setInterval(() => this.sweepSafely(), ATTEMPT_SWEEP_INTERVAL_MS);
        this.sweepTimer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.sweepTimer);
    }

    /**
     * May a password check for this email run now? If so it is marked as
     * running until `endPasswordCheck`, so parallel requests cannot multiply
     * guesses (SC-006).
     */
    beginPasswordCheck(email: string): LimitDecision {
        const now = this.clock.now().getTime();
        const record = this.emails.get(email);
        if (record?.isInFlight) return { allowed: false, retryAfterMs: IN_FLIGHT_RETRY_MS };
        if (record && record.failures > 0 && now - record.lastFailureAt < EMAIL_PAUSE_RESET_MS) {
            const pause = Math.min(EMAIL_PAUSE_BASE_MS * 2 ** (record.failures - 1), EMAIL_PAUSE_MAX_MS);
            const waitMs = record.lastFailureAt + pause - now;
            if (waitMs > 0) return { allowed: false, retryAfterMs: waitMs };
        }
        if (record && now - record.lastFailureAt >= EMAIL_PAUSE_RESET_MS) record.failures = 0;
        if (record) record.isInFlight = true;
        else this.emails.set(email, { failures: 0, lastFailureAt: now, isInFlight: true });
        return ALLOWED;
    }

    /** Ends the check begun by `beginPasswordCheck`: a success resets the pause, a failure doubles it. */
    endPasswordCheck(email: string, hasSucceeded: boolean): void {
        const record = this.emails.get(email);
        if (!record) return;
        if (hasSucceeded) {
            this.emails.delete(email);
            return;
        }
        record.isInFlight = false;
        record.failures += 1;
        record.lastFailureAt = this.clock.now().getTime();
    }

    /** Ends a check that could not run (an unexpected error): nothing is counted. */
    cancelPasswordCheck(email: string): void {
        const record = this.emails.get(email);
        if (!record) return;
        if (record.failures === 0) this.emails.delete(email);
        else record.isInFlight = false;
    }

    checkSignInSource(source: string): LimitDecision {
        return this.windowDecision(
            this.failedSignIns,
            source,
            SOURCE_FAILED_SIGN_INS_LIMIT,
            SOURCE_FAILED_SIGN_INS_WINDOW_MS,
        );
    }

    recordFailedSignIn(source: string): void {
        this.append(this.failedSignIns, source);
    }

    /** Counts a sign-up attempt from this source if it is within the limit. */
    takeSignUp(source: string): LimitDecision {
        const decision = this.windowDecision(this.signUps, source, SOURCE_SIGN_UPS_LIMIT, SOURCE_SIGN_UPS_WINDOW_MS);
        if (decision.allowed) this.append(this.signUps, source);
        return decision;
    }

    /** FR-024: erases every record that would otherwise outlive the hour after its last attempt. */
    sweep(): void {
        const now = this.clock.now().getTime();
        const eraseBefore = now - (ATTEMPT_RECORD_TTL_MS - ATTEMPT_SWEEP_INTERVAL_MS);
        for (const [email, record] of this.emails) {
            if (!record.isInFlight && record.lastFailureAt <= eraseBefore) this.emails.delete(email);
        }
        this.sweepWindows(this.failedSignIns, Math.max(eraseBefore, now - SOURCE_FAILED_SIGN_INS_WINDOW_MS));
        this.sweepWindows(this.signUps, Math.max(eraseBefore, now - SOURCE_SIGN_UPS_WINDOW_MS));
    }

    /** The scheduled sweep: a failure is logged (error class only) and the next tick tries again. */
    private sweepSafely(): void {
        try {
            this.sweep();
        } catch (error) {
            this.logger.error(`AttemptLimiter sweep failed: ${error instanceof Error ? error.name : 'unknown'}`);
        }
    }

    /** How many emails and sources have a record — for tests of FR-024. */
    recordCount(): number {
        return this.emails.size + this.failedSignIns.size + this.signUps.size;
    }

    private windowDecision(
        records: Map<string, number[]>,
        source: string,
        limit: number,
        windowMs: number,
    ): LimitDecision {
        const now = this.clock.now().getTime();
        const times = (records.get(source) ?? []).filter(time => time > now - windowMs);
        if (times.length === 0) records.delete(source);
        else records.set(source, times);
        const oldest = times[0];
        if (times.length < limit || oldest === undefined) return ALLOWED;
        return { allowed: false, retryAfterMs: oldest + windowMs - now };
    }

    private append(records: Map<string, number[]>, source: string): void {
        const times = records.get(source) ?? [];
        times.push(this.clock.now().getTime());
        records.set(source, times);
    }

    private sweepWindows(records: Map<string, number[]>, eraseBefore: number): void {
        for (const [source, times] of records) {
            const kept = times.filter(time => time > eraseBefore);
            if (kept.length === 0) records.delete(source);
            else records.set(source, kept);
        }
    }
}
