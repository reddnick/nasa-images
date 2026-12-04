import { Checked, failed, isFilledString, isIsoDateTime, isRecord, passed } from '../../../core/validation/checked';

import { AccountDto } from './account.models';

/*
 * What the app relies on in the account API's answer (auth/accounts plan
 * «API contract», FR-021). Only the four fields are returned, so nothing the
 * app did not ask for reaches the store. The account state is provided at
 * the root, so this check is in the initial bundle: a hand check, not Zod
 * (`core/validation/checked.ts`, sync T462).
 */

export const accountDtoSchema = {
    safeParse(value: unknown): Checked<AccountDto> {
        if (!isRecord(value)) return failed('', 'an object');
        const { id, email, createdAt, lastSignInAt } = value;
        if (!isFilledString(id)) return failed('id', 'a non-empty string');
        if (!isFilledString(email)) return failed('email', 'a non-empty string');
        if (!isIsoDateTime(createdAt)) return failed('createdAt', 'an ISO date-time');
        if (!isIsoDateTime(lastSignInAt)) return failed('lastSignInAt', 'an ISO date-time');
        return passed({ id, email, createdAt, lastSignInAt });
    },
};

/** `{ data }` around every successful body that has one (`201`, `200`). */
export const accountEnvelopeSchema = {
    safeParse(value: unknown): Checked<{ readonly data: AccountDto }> {
        if (!isRecord(value)) return failed('', 'an object');
        const dto = accountDtoSchema.safeParse(value['data']);
        if (!dto.success) return failed(`data.${dto.error.path}`.replace(/\.$/, ''), dto.error.expected);
        return passed({ data: dto.data });
    },
};
