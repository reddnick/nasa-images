import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import { type AuthContext, authContextOf } from './auth-context.js';
import { AuthErrors } from './auth.errors.js';

/** The `AuthContext` that `SessionGuard` attached; use only on guarded routes. */
export const CurrentSession = createParamDecorator((_data: unknown, context: ExecutionContext): AuthContext => {
    const auth = authContextOf(context.switchToHttp().getRequest<Request>());
    if (!auth) throw AuthErrors.notSignedIn();
    return auth;
});
