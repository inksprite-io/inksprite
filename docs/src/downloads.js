/**
 * The desktop app's builds as the download page offers them, and which one
 * suits the visitor's computer. Each links to the latest release's copy
 * without a version in its name, so a link stays the same from one release
 * to the next.
 */

/** Where the latest release's files are. */
export const RELEASES = 'https://github.com/inksprite-io/inksprite/releases/latest/download';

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
	{ file: 'inksprite-win-arm64.exe', system: 'windows', processor: 'arm64', kind: 'exe', label: 'ARM' },
	{ file: 'inksprite-linux-amd64.deb', system: 'linux', processor: 'x64', kind: 'deb', label: 'x64' },
	{ file: 'inksprite-linux-arm64.deb', system: 'linux', processor: 'arm64', kind: 'deb', label: 'ARM' },
	{ file: 'inksprite-linux-x86_64.AppImage', system: 'linux', processor: 'x64', kind: 'AppImage', label: 'x64' },
	{ file: 'inksprite-linux-arm64.AppImage', system: 'linux', processor: 'arm64', kind: 'AppImage', label: 'ARM' },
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
