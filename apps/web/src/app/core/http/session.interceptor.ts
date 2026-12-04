import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';

import { SessionEvents, SessionLossReason } from '../auth/session-events';
import { isAppError } from '../error/app-error';

import { REPORTS_SESSION_LOSS } from './http-context.tokens';

const LOSS_BY_API_CODE: Readonly<Record<string, SessionLossReason>> = {
    'auth.session-expired': 'session-expired',
    'auth.account-deleted': 'account-deleted',
};

/**
 * Reports a session the server stopped accepting (auth/accounts plan
 * «Session lost while in use»), whichever domain sent the request, so the
 * header and every view learn it at once. Runs just outside the error
 * interceptor and therefore sees mapped `AppError`s; the error itself
 * passes through unchanged to its caller.
 */
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
    if (!request.context.get(REPORTS_SESSION_LOSS)) {
        return next(request);
    }
    const events = inject(SessionEvents);
    return next(request).pipe(
        tap({
            error: (error: unknown) => {
                const reason = isAppError(error) && error.apiCode ? LOSS_BY_API_CODE[error.apiCode] : undefined;
                if (reason) events.report(reason);
            },
        }),
    );
};
