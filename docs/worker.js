/* global Headers, Request, Response */
/**
 * The docs site on Cloudflare (`wrangler.jsonc`), which also answers for
 * inksprite.io: the same build serves both. Cloudflare serves the built site
 * in `dist` itself; this runs only for `/` and `/install`:
 *
 * - `/` is the landing page (`src/pages/index.astro`), but on the guide's own
 *   address, where it goes to Getting Started, and for now on inksprite.io,
 *   where it goes to the app: the page is built, and its words aren't
 *   written. On any other address, a preview's, it is the page.
 * - `/install`, the install script, is served as plain text, so a browser
 *   shows it to be read rather than downloading it.
 */

/** Where the guide's front page sends its readers. */
const GUIDE = '/getting-started/';

/** Where inksprite.io's front page sends its visitors until the landing page is written. */
const APP = 'https://app.inksprite.io/';

/**
 * Answer a request that reached the Worker.
 *
 * @param {Request} request
 * @param {{fetch: (request: Request) => Promise<Response>}} assets - The built site
 * @returns {Promise<Response>}
 */
export async function handle(request, assets) {
	const url = new URL(request.url);
	if (url.pathname === '/' && url.hostname.startsWith('docs.')) {
		// Temporary, so that browsers ask again if the guide gets a front page.
		return Response.redirect(new URL(GUIDE, url).href, 302);
	}
	if (url.pathname === '/' && url.hostname === 'inksprite.io') {
		// Temporary, so that browsers ask again once the landing page is there.
		return Response.redirect(APP, 307);
	}
	const response = await assets.fetch(request);
	if (url.pathname !== '/install' || !response.ok) return response;
	const headers = new Headers(response.headers);
	headers.set('content-type', 'text/plain; charset=utf-8');
	headers.set('cache-control', 'no-cache');
	return new Response(response.body, { status: response.status, headers });
}

export default {
	/**
	 * @param {Request} request
	 * @param {{ASSETS: {fetch: (request: Request) => Promise<Response>}}} env
	 */
	fetch: (request, env) => handle(request, env.ASSETS),
};
