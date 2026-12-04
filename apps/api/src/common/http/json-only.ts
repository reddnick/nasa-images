import { HttpStatus } from '@nestjs/common';
import type { RequestHandler } from 'express';

import { CommonErrorCode } from '../errors/error-codes.js';

/**
 * Every request body must be `application/json` (QA 2026-12-04, login CSRF).
 * An HTML form on another site can send only form-encoded, multipart or
 * `text/plain` bodies, and a top-level cross-site POST stores even a
 * `SameSite=Strict` cookie — so a form could sign the browser in to an
 * account of the attacker's choosing. A JSON body from another site needs a
 * CORS preflight, which `CORS_ORIGINS` refuses. Anything else is answered
 * `415 http.unsupported-media-type` in the error envelope before any parser
 * or route sees it; a request without a body, or with an empty one, passes.
 */
export function jsonOnlyBodies(): RequestHandler {
    return (req, res, next) => {
        // `req.is(type)` is null without a body, the type when it matches, false otherwise. An empty
        // body (`Content-Length: 0`, as a proxy may add to a DELETE) carries nothing to parse.
        if (req.headers['content-length'] === '0' || req.is('application/json') !== false) {
            next();
            return;
        }
        res.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE).json({
            error: {
                code: CommonErrorCode.UnsupportedMediaType,
                message: 'Only application/json request bodies are accepted.',
            },
        });
    };
}
