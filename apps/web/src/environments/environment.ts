// Ships to the browser — nothing secret here. The NASA API needs no key
// (ADR-0003), so one environment serves development and production.
export const environment = {
    nasaApiBaseUrl: 'https://images-api.nasa.gov',
    /** The account API (auth/accounts): same origin, proxied by `proxy.conf.mjs` in development. */
    accountApiBaseUrl: '/api/v1',
} as const;
