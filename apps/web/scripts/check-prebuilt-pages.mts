/**
 * A step of `pnpm build` (platform/prerender): runs the checks of
 * `prebuilt-pages.mts` on every HTML file of `dist/web/browser` and fails the
 * build on any problem — a prebuilt page that redirects, leaks personal
 * state, lost its autofocus or scripts message, or a page prebuilt that
 * the spec keeps client-only.
 *
 *   node scripts/check-prebuilt-pages.mts
 *
 * The privacy policy's headings are read from its template, so the check
 * follows the policy without a second copy of it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { checkPrebuiltPages } from './prebuilt-pages.mts';

const BROWSER = resolve(import.meta.dirname, '../dist/web/browser');
const PRIVACY_TEMPLATE = resolve(
    import.meta.dirname,
    '../src/app/features/account/pages/privacy-policy/privacy-policy.page.html',
);

const pages = new Map(
    readdirSync(BROWSER, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
        .map(entry => {
            const path = join(entry.parentPath, entry.name);
            return [relative(BROWSER, path).split('\\').join('/'), readFileSync(path, 'utf8')] as const;
        }),
);
const headings = [...readFileSync(PRIVACY_TEMPLATE, 'utf8').matchAll(/<h2\b[^>]*>\s*([^<]+?)\s*<\/h2>/g)].map(
    match => match[1] ?? '',
);
if (headings.length === 0) throw new Error(`no <h2> headings found in ${PRIVACY_TEMPLATE}`);

const problems = checkPrebuiltPages(pages, headings);
if (problems.length > 0) {
    throw new Error(`the prebuilt pages are not as platform/prerender asks:\n  ${problems.join('\n  ')}`);
}
process.stdout.write(`check-prebuilt-pages: ${pages.size} pages, ${headings.length} policy headings — ok\n`);
