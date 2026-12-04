import * as z from 'zod/mini';

/**
 * What the app relies on in the account API's answer (auth/accounts plan
 * «API contract», FR-021). `z.object` strips unknown fields, so nothing the
 * app did not ask for reaches the store. `zod/mini` keeps the eager bundle
 * small — the account state is provided at the root (plan «Web › Edge cases»).
 */
export const accountDtoSchema = z.object({
    id: z.string().check(z.minLength(1)),
    email: z.string().check(z.minLength(1)),
    createdAt: z.iso.datetime(),
    lastSignInAt: z.iso.datetime(),
});

/** `{ data }` around every successful body that has one (`201`, `200`). */
export const accountEnvelopeSchema = z.object({ data: accountDtoSchema });
