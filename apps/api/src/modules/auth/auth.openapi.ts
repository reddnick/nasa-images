import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiCookieAuth } from '@nestjs/swagger';

import { ApiErrorResponse } from '../../common/openapi/api-responses.decorators.js';

import { AuthErrorCode } from './auth.errors.js';

/** Guarded routes document the cookie and their three 401s. */
export function ApiSessionRequired(): MethodDecorator & ClassDecorator {
    return applyDecorators(
        ApiCookieAuth(),
        ApiErrorResponse(
            HttpStatus.UNAUTHORIZED,
            [AuthErrorCode.NotSignedIn, AuthErrorCode.SessionExpired, AuthErrorCode.AccountDeleted],
            'No live session: none sent, ended or expired, or its account no longer exists. A cookie the request carried is cleared.',
        ),
    );
}

/** Routes behind an attempt limit (FR-011). */
export function ApiTooManyAttempts(): MethodDecorator & ClassDecorator {
    return ApiErrorResponse(
        HttpStatus.TOO_MANY_REQUESTS,
        [AuthErrorCode.TooManyAttempts],
        'A limit of FR-011 applies; `Retry-After` and `details.retryAfterSeconds` say when to try again.',
    );
}
