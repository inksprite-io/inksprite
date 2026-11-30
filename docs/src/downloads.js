/**
 * The desktop app's builds as the download page offers them: which one suits
 * the visitor's computer, each system's card, and how a build's signature is
 * checked by hand. Each links to the latest release's copy without a version
 * in its name, so a link stays the same from one release to the next.
 */

/** Where the latest release's files are. */
export const RELEASES = 'https://github.com/inksprite-io/inksprite/releases/latest/download';

/** The one line that installs the app from a terminal, on a Mac or on Linux. */
export const INSTALL = 'curl -fsSL https://inksprite.io/install | sh';

/**
 * The public half of the key the Linux builds are signed with, as openssl
 * reads it (`docs/public/signing-key.pem`, the first of the app's own in
 * `app/electron/src/updateKeys.js`).
 */
export const SIGNING_KEY = 'https://inksprite.io/signing-key.pem';

/**
 * @typedef {'mac' | 'windows' | 'linux'} System
 * @typedef {'arm64' | 'x64'} Processor
 * @typedef {object} Build
 * @property {string} file - Its name in the release, without the version
 * @property {System} system
 * @property {Processor} processor
 * @property {string} kind - The kind of file: dmg, exe, deb or AppImage
 * @property {string} label - What the page calls it, beside its system's name
 */

/** @type {Build[]} */
export const BUILDS = [
	{ file: 'inksprite-mac-arm64.dmg', system: 'mac', processor: 'arm64', kind: 'dmg', label: 'Apple silicon' },
	{ file: 'inksprite-mac-x64.dmg', system: 'mac', processor: 'x64', kind: 'dmg', label: 'Intel' },
	{ file: 'inksprite-win-x64.exe', system: 'windows', processor: 'x64', kind: 'exe', label: 'x64' },
	{ file: 'inksprite-win-arm64.exe', system: 'windows', processor: 'arm64', kind: 'exe', label: 'ARM64' },
	{ file: 'inksprite-linux-amd64.deb', system: 'linux', processor: 'x64', kind: 'deb', label: 'x64' },
	{ file: 'inksprite-linux-arm64.deb', system: 'linux', processor: 'arm64', kind: 'deb', label: 'ARM64' },
	{ file: 'inksprite-linux-x86_64.AppImage', system: 'linux', processor: 'x64', kind: 'AppImage', label: 'x64' },
	{ file: 'inksprite-linux-arm64.AppImage', system: 'linux', processor: 'arm64', kind: 'AppImage', label: 'ARM64' },
];

/** Each system's name on the page. */
export const SYSTEMS = { mac: 'macOS', windows: 'Windows', linux: 'Linux' };

/**
 * A build's address.
 *
 * @param {Build} build
 * @returns {string}
 */
export const linkTo = (build) => `${RELEASES}/${build.file}`;

/**
 * What the visitor's computer is, as far as the browser says. Chrome and Edge
 * say the processor when asked (`hints`, from `navigator.userAgentData`);
 * Safari and Firefox say a Mac is Intel whatever it is, so a Mac is left
 * unknown unless the hints say. An iPad says it's a Mac, and is told apart by
 * its touch screen.
 *
 * @param {object} browser
 * @param {string} browser.userAgent
 * @param {number} [browser.maxTouchPoints]
 * @param {{platform?: string, architecture?: string}} [browser.hints]
 * @returns {{system: System | null, processor: Processor | null}}
 */
export function detect({ userAgent, maxTouchPoints = 0, hints = {} }) {
	return { system: systemOf(userAgent, maxTouchPoints, hints.platform), processor: processorOf(userAgent, hints.architecture) };
}

/**
 * @param {string} userAgent
 * @param {number} maxTouchPoints
 * @param {string} [platform] - The hints' name for the system
 * @returns {System | null}
 */
function systemOf(userAgent, maxTouchPoints, platform) {
	if (platform === 'macOS') return 'mac';
	if (platform === 'Windows') return 'windows';
	if (platform === 'Linux' || platform === 'Chrome OS') return 'linux';
	if (platform) return null;
	if (/Android|iPhone|iPad|iPod/.test(userAgent)) return null;
	if (/Macintosh/.test(userAgent)) return maxTouchPoints > 1 ? null : 'mac';
	if (/Windows/.test(userAgent)) return 'windows';
	if (/CrOS|Linux|X11/.test(userAgent)) return 'linux';
	return null;
}

/**
 * @param {string} userAgent
 * @param {string} [architecture] - The hints' name for the processor
 * @returns {Processor | null}
 */
function processorOf(userAgent, architecture) {
	if (architecture === 'arm') return 'arm64';
	if (architecture === 'x86') return 'x64';
	if (/aarch64|arm64/i.test(userAgent)) return 'arm64';
	if (/x86_64|x64|Win64|WOW64|amd64/i.test(userAgent)) return 'x64';
	return null;
}

/**
 * The build the page's button gives: on a Mac, Apple silicon's unless the
 * browser says Intel; on Windows, x64's unless it says ARM; on Linux, the
 * .deb, the most common, for the processor. None for a phone or a tablet.
 *
 * @param {{system: System | null, processor: Processor | null}} computer
 * @returns {Build | null}
 */
export function pick({ system, processor }) {
	if (!system) return null;
	const wanted = system === 'mac' ? (processor === 'x64' ? 'x64' : 'arm64') : processor === 'arm64' ? 'arm64' : 'x64';
	return BUILDS.find((build) => build.system === system && build.processor === wanted && build.kind !== 'AppImage') ?? null;
}

/**
 * A build by what it is.
 *
 * @param {System} system
 * @param {Processor} processor
 * @param {string} kind
 * @returns {Build}
 */
function buildOf(system, processor, kind) {
	const build = BUILDS.find((each) => each.system === system && each.processor === processor && each.kind === kind);
	if (!build) throw new Error(`There is no ${kind} for ${system} on ${processor}.`);
	return build;
}

/**
 * What the top of the page gives the visitor's computer: a button for its
 * build, and under it the other build of its system as a question, since a
 * browser often can't say which processor it is on. No browser says which
 * Linux it is on, so Linux gets a button for each kind of build and no
 * question. Null for a phone or a tablet.
 *
 * @param {{system: System | null, processor: Processor | null}} computer
 * @returns {{buttons: Offer[], question?: Offer} | null}
 */
export function offered(computer) {
	const build = pick(computer);
	if (!build) return null;
	const { system, processor } = build;
	if (system === 'linux') {
		return {
			buttons: [
				{ build, label: 'Download for Debian/Ubuntu (.deb)' },
				{ build: buildOf('linux', processor, 'AppImage'), label: 'Download for other distros (AppImage)' },
			],
		};
	}
	const button = { build, label: `Download for ${SYSTEMS[system]}` };
	if (system === 'mac') {
		return processor === 'arm64'
			? { buttons: [button], question: { build: buildOf('mac', 'x64', 'dmg'), label: 'Intel Mac?' } }
			: { buttons: [button], question: { build: buildOf('mac', 'arm64', 'dmg'), label: 'Apple silicon?' } };
	}
	return processor === 'x64'
		? { buttons: [button], question: { build: buildOf('windows', 'arm64', 'exe'), label: 'ARM PC?' } }
		: { buttons: [button], question: { build: buildOf('windows', 'x64', 'exe'), label: 'Intel or AMD PC?' } };
}

/**
 * A link on a card: a build, under what the card calls it.
 *
 * @typedef {object} Offer
 * @property {Build} build
 * @property {string} label
 *
 * A system's card: the build most people on it want as its button, and the
 * rest as rows of small links under it, a row led by a word where its links
 * share one.
 *
 * @typedef {object} Card
 * @property {System} system
 * @property {Offer} primary
 * @property {{lead?: string, offers: Offer[]}[]} rows
 */

/** @type {Card[]} */
export const CARDS = [
	{
		system: 'windows',
		primary: { build: buildOf('windows', 'x64', 'exe'), label: 'x64 installer' },
		rows: [{ offers: [{ build: buildOf('windows', 'arm64', 'exe'), label: 'ARM64 installer' }] }],
	},
	{
		system: 'mac',
		primary: { build: buildOf('mac', 'arm64', 'dmg'), label: 'Apple silicon' },
		rows: [{ offers: [{ build: buildOf('mac', 'x64', 'dmg'), label: 'Intel' }] }],
	},
	{
		system: 'linux',
		primary: { build: buildOf('linux', 'x64', 'AppImage'), label: 'AppImage' },
		rows: [
			{ offers: [{ build: buildOf('linux', 'x64', 'deb'), label: 'Debian/Ubuntu (.deb)' }] },
			{
				lead: 'ARM64',
				offers: [
					{ build: buildOf('linux', 'arm64', 'AppImage'), label: 'AppImage' },
					{ build: buildOf('linux', 'arm64', 'deb'), label: '.deb' },
				],
			},
		],
	},
];

/**
 * The commands that check a Linux build's signature by hand: the build and
 * its signature from the release (curl takes the braces as both names), our
 * key from the site, and openssl's check of one against the other, which
 * answers "Verified OK". The release workflow makes the signature
 * (`signFile` in `app/electron/src/updateSignature.js`).
 *
 * @param {Build} build
 * @returns {string[]}
 */
export function verifying(build) {
	return [
		`curl -fsSLO "${linkTo(build)}{,.signature}"`,
		`curl -fsSLO ${SIGNING_KEY}`,
		`openssl dgst -sha256 -verify signing-key.pem -signature ${build.file}.signature ${build.file}`,
	];
}

/**
 * The check a Mac makes of the app as it is installed: that it is signed by
 * its developer and notarized by Apple. The release workflow runs the same on
 * each build.
 */
export const VERIFYING_ON_MAC = 'spctl --assess --type execute --verbose=2 /Applications/inksprite.app';
