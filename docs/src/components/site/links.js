/**
 * Where inksprite.io's own pages link to. The guide is a site of its own at
 * docs.inksprite.io, built with these pages; while they're worked on
 * (`astro dev`), its links stay on the same server.
 */

/** inksprite.io itself. */
export const SITE = 'https://inksprite.io';

/** The app. */
export const APP = 'https://app.inksprite.io/';

/** The guide, on the same server while the pages are worked on. */
export const DOCS = import.meta.env.DEV ? '' : 'https://docs.inksprite.io';

/** The public repository. */
export const GITHUB = 'https://github.com/inksprite-io/inksprite';

/** Where to ask for help. */
export const HELP = `${GITHUB}/discussions`;

/** Where to write to us. */
export const FEEDBACK = 'feedback@inksprite.io';

/** The Features menu: what inksprite has for each kind of use, a page of the guide each. */
export const FEATURES = [
	{ label: 'Creative Writing', href: `${DOCS}/features/creative-writing/` },
	{ label: 'Research and Learning', href: `${DOCS}/features/research/` },
	{ label: 'Spec-Driven Development', href: `${DOCS}/features/coding-agents/` },
	{ label: 'Roleplay and Tabletop Gaming', href: `${DOCS}/features/roleplay-and-games/` },
];
