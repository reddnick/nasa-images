import { randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

export interface ScryptCost {
    readonly N: number;
    readonly r: number;
    readonly p: number;
}

/** OWASP's minimum for scrypt: 2^17 × 8 × 1 — 128 MiB and ~190 ms per check (ADR-0008). */
export const DEFAULT_SCRYPT_COST: ScryptCost = { N: 2 ** 17, r: 8, p: 1 };

/** Injection token of the cost; tests provide a cheaper one. */
export const PASSWORD_HASH_COST = Symbol('PASSWORD_HASH_COST');

const PREFIX = 'scrypt';
const SALT_BYTES = 16;
const KEY_BYTES = 64;

interface ParsedHash {
    readonly cost: ScryptCost;
    readonly salt: Buffer;
    readonly key: Buffer;
}

function derive(password: string, salt: Buffer, cost: ScryptCost, keyLength: number): Promise<Buffer> {
    // scrypt needs 128 × N × r × p bytes; allow twice that so no valid cost is refused.
    const options: ScryptOptions = { ...cost, maxmem: 2 * 128 * cost.N * cost.r * cost.p };
    return new Promise((resolve, reject) => {
        // NIST SP 800-63B: normalise Unicode so the same password typed on two
        // keyboards matches. Spaces and case are left exactly as typed (FR-003).
        scrypt(password.normalize('NFKC'), salt, keyLength, options, (error, key) =>
            error ? reject(error) : resolve(key),
        );
    });
}

function positiveInt(text: string | undefined): number | undefined {
    if (text === undefined || !/^\d+$/.test(text)) return undefined;
    const value = Number(text);
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function parse(stored: string): ParsedHash | undefined {
    const [prefix, n, r, p, salt, key] = stored.split('$');
    const N = positiveInt(n);
    const rValue = positiveInt(r);
    const pValue = positiveInt(p);
    if (prefix !== PREFIX || N === undefined || rValue === undefined || pValue === undefined) return undefined;
    if (!salt || !key) return undefined;
    return {
        cost: { N, r: rValue, p: pValue },
        salt: Buffer.from(salt, 'base64url'),
        key: Buffer.from(key, 'base64url'),
    };
}

/**
 * Passwords in a form that cannot be read back (FR-018): scrypt from
 * node:crypto, stored as `scrypt$N$r$p$salt$key` so the cost can rise
 * without a migration (ADR-0008).
 */
@Injectable()
export class PasswordHasher {
    constructor(@Inject(PASSWORD_HASH_COST) private readonly cost: ScryptCost) {}

    async hash(password: string): Promise<string> {
        const salt = randomBytes(SALT_BYTES);
        const key = await derive(password, salt, this.cost, KEY_BYTES);
        const { N, r, p } = this.cost;
        return [PREFIX, N, r, p, salt.toString('base64url'), key.toString('base64url')].join('$');
    }

    /** `false` for a wrong password and for a stored value it cannot read. */
    async verify(password: string, stored: string): Promise<boolean> {
        const parsed = parse(stored);
        if (!parsed) return false;
        let candidate: Buffer;
        try {
            candidate = await derive(password, parsed.salt, parsed.cost, parsed.key.length);
        } catch {
            return false; // an unusable cost in the stored value
        }
        return timingSafeEqual(candidate, parsed.key);
    }

    /** The stored value was made with another cost — rehash after the next successful check. */
    needsRehash(stored: string): boolean {
        const parsed = parse(stored);
        if (!parsed) return true;
        const { N, r, p } = parsed.cost;
        return N !== this.cost.N || r !== this.cost.r || p !== this.cost.p;
    }
}
