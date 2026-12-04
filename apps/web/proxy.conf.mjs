// Dev server only (auth/accounts plan «Web › Dev setup»): the browser sees one origin, so the
// SameSite=Strict, host-only session cookie behaves as in a same-origin deployment and there is
// no CORS preflight. `API_PROXY_TARGET` points elsewhere (the live e2e suite uses :3100).
const target = process.env['API_PROXY_TARGET'] ?? 'http://localhost:3000';

export default {
    '/api': { target, secure: false, changeOrigin: false },
};
