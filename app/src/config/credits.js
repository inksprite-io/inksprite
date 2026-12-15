/**
 * @module config/credits
 * @description Other people's work that ships with inksprite, and the credit
 * each asks for. Settings › About shows it in the app, and CREDITS.md at the
 * repository root says the same to a reader of the source; a test holds the
 * three together.
 *
 * The icons are from the Noun Project, under CC BY 3.0, which asks for the
 * title, the creator and the license wherever the icon is used. Each icon
 * component under `components/icons/` draws one of them, except the few
 * drawn for inksprite itself (`OWN_ICONS`); the SVG it came from is kept
 * under `public/static/icons/`, named for its number on the site.
 *
 * The spelling and grammar checker is Harper, under the Apache License 2.0,
 * which asks that a copy of the license go with it.
 *
 * Diagrams are drawn by Mermaid, under the MIT License, with two of the
 * packages it brings: elkjs, under the Eclipse Public License 2.0 or the GPL
 * 3.0 or later, which inksprite takes under the GPL, and khroma, under the
 * MIT License. Both MIT licenses ask that their notice go with the program.
 *
 * The desktop app's Python is Pyodide, under the Mozilla Public License 2.0,
 * which asks that whoever receives it be told where its source is: its credit
 * links there. CREDITS.md also names the CPython its build holds, and the
 * smaller packages the ones here need. The wheels go in the app unchanged.
 */

/**
 * @typedef {Object} IconCredit
 * @property {number} id - The icon's number on the Noun Project, as in its file name
 * @property {string} title - Its title there
 * @property {string} creator - Its creator's name there
 * @property {string} file - The SVG as downloaded, under `public/static/icons/`
 * @property {string[]} usedAs - What inksprite makes of it: icon components,
 *   adapted copies, or the SVG itself where the stylesheet draws it (a
 *   callout's icon, `utils/callouts.js`); empty when nothing uses it yet
 */

/** @typedef {{ name: string, url: string }} License */

/**
 * A program the app runs, by whom, and under what license.
 *
 * @typedef {Object} ProgramCredit
 * @property {string} name
 * @property {string} url - Its home
 * @property {string} by
 * @property {string} use - What the app does with it
 * @property {License} license
 */

/** @type {readonly ProgramCredit[]} */
export const PROGRAM_CREDITS = Object.freeze([
  {
    name: 'Harper',
    url: 'https://writewithharper.com',
    by: 'Automattic',
    use: 'Spelling and grammar',
    license: { name: 'Apache License 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
  },
  {
    name: 'Mermaid',
    url: 'https://mermaid.js.org',
    by: 'Knut Sveidqvist and contributors',
    use: 'Diagrams',
    license: {
      name: 'MIT License',
      url: 'https://github.com/mermaid-js/mermaid/blob/develop/LICENSE',
    },
  },
  {
    name: 'elkjs',
    url: 'https://github.com/kieler/elkjs',
    by: 'the Eclipse Layout Kernel contributors',
    use: 'Diagram layout',
    license: {
      name: 'Eclipse Public License 2.0 or GPL 3.0 or later',
      url: 'https://github.com/kieler/elkjs/blob/master/LICENSE.md',
    },
  },
  {
    name: 'khroma',
    url: 'https://github.com/fabiospampinato/khroma',
    by: 'Fabio Spampinato and Andrew Maney',
    use: 'Diagram colours',
    license: {
      name: 'MIT License',
      url: 'https://github.com/fabiospampinato/khroma/blob/master/license',
    },
  },
  {
    name: 'Pyodide',
    url: 'https://github.com/pyodide/pyodide',
    by: 'the Pyodide contributors',
    use: 'Python, in the desktop app',
    license: { name: 'Mozilla Public License 2.0', url: 'https://www.mozilla.org/en-US/MPL/2.0/' },
  },
  {
    name: 'NumPy',
    url: 'https://numpy.org',
    by: 'the NumPy developers',
    use: 'Python, in the desktop app',
    license: {
      name: 'BSD 3-Clause License',
      url: 'https://github.com/numpy/numpy/blob/main/LICENSE.txt',
    },
  },
  {
    name: 'pandas',
    url: 'https://pandas.pydata.org',
    by: 'the pandas development team',
    use: 'Python, in the desktop app',
    license: {
      name: 'BSD 3-Clause License',
      url: 'https://github.com/pandas-dev/pandas/blob/main/LICENSE',
    },
  },
  {
    name: 'Apache Arrow',
    url: 'https://arrow.apache.org',
    by: 'the Apache Software Foundation',
    use: 'Python, in the desktop app',
    license: { name: 'Apache License 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
  },
  {
    name: 'DuckDB',
    url: 'https://duckdb.org',
    by: 'the DuckDB Foundation',
    use: 'Python, in the desktop app',
    license: { name: 'MIT License', url: 'https://github.com/duckdb/duckdb/blob/main/LICENSE' },
  },
])

/** @type {License} */
export const ICON_LICENSE = {
  name: 'CC BY 3.0',
  url: 'https://creativecommons.org/licenses/by/3.0/',
}

/** @type {readonly IconCredit[]} */
export const ICON_CREDITS = Object.freeze([
  {
    id: 6393006,
    title: 'AI',
    creator: 'Waleed Elagamy',
    file: 'noun-ai-6393006.svg',
    usedAs: ['AiIcon'],
  },
  {
    id: 6447727,
    title: 'AI',
    creator: 'Waleed Elagamy',
    file: 'noun-ai-6447727.svg',
    usedAs: ['AiNetworkIcon'],
  },
  {
    id: 6480915,
    title: 'AI',
    creator: 'Palash Jain',
    file: 'noun-ai-6480915.svg',
    usedAs: ['AiSparklesIcon'],
  },
  {
    id: 7632949,
    title: 'ai message',
    creator: 'Glyphy',
    file: 'noun-ai-message-7632949.svg',
    usedAs: ['AiMessageIcon'],
  },
  {
    id: 4388762,
    title: 'books',
    creator: 'denimao',
    file: 'noun-books-4388762.svg',
    usedAs: ['BooksIcon'],
  },
  {
    id: 8002203,
    title: 'chat',
    creator: 'Vector Place',
    file: 'noun-chat-8002203.svg',
    usedAs: ['ChatIcon'],
  },
  {
    id: 8004645,
    title: 'chat',
    creator: 'Dwi ridwanto',
    file: 'noun-chat-8004645.svg',
    usedAs: ['ChatBubbleIcon'],
  },
  {
    id: 1577616,
    title: 'Clapperboard',
    creator: 'Ayub Irawan',
    file: 'noun-clapperboard-1577616.svg',
    usedAs: ['SceneIcon'],
  },
  {
    id: 7940133,
    title: 'Clapperboard',
    creator: 'Anamika singh',
    file: 'noun-clapperboard-7940133.svg',
    usedAs: [],
  },
  {
    id: 8502246,
    title: 'Crystal Ball',
    creator: 'Jajang Nurrahman',
    file: 'noun_CrystalBall_8502246.svg',
    usedAs: ['noun_CrystalBall_8502246.svg'],
  },
  {
    id: 6524196,
    title: 'D20',
    creator: 'Lucas Rathgeb',
    file: 'noun_D20_6524196.svg',
    usedAs: ['noun_D20_6524196.svg'],
  },
  {
    id: 5498091,
    title: 'dock bottom',
    creator: 'Gregor Cresnar',
    file: 'noun-dock-bottom-5498091.svg',
    usedAs: [],
  },
  {
    id: 3010895,
    title: 'Electronics',
    creator: 'Fauzan Adiima',
    file: 'noun-electronics-3010895.svg',
    usedAs: ['ChipIcon'],
  },
  {
    id: 381125,
    title: 'Electronics',
    creator: 'Marie Van den Broeck',
    file: 'noun-electronics-381125.svg',
    usedAs: [],
  },
  {
    id: 5035531,
    title: 'Fit Width',
    creator: 'Gregor Cresnar',
    file: 'noun_FitWidth_5035531.svg',
    usedAs: ['FitWidthIcon'],
  },
  {
    id: 446783,
    title: 'Full Screen',
    creator: 'Ruben Semedo',
    file: 'noun-full-screen-446783.svg',
    usedAs: ['FullScreenIcon'],
  },
  {
    id: 3674578,
    title: 'in process',
    creator: 'Laura',
    file: 'noun_inprocess_3674578.svg',
    usedAs: ['InProcessIcon'],
  },
  {
    id: 1554694,
    title: 'Library',
    creator: 'Rich Paul',
    file: 'noun-library-1554694.svg',
    usedAs: ['LibraryIcon'],
  },
  {
    id: 4243101,
    title: 'Magic Book',
    creator: 'Juicy Fish',
    file: 'noun-magic-book-4243101.svg',
    usedAs: ['MagicBookIcon'],
  },
  {
    id: 7640296,
    title: 'Magic Book',
    creator: 'Icon Set',
    file: 'noun-magic-book-7640296.svg',
    usedAs: ['MagicBookAltIcon'],
  },
  {
    id: 4420245,
    title: 'magic books',
    creator: 'Alice Noir',
    file: 'noun-magic-books-4420245.svg',
    usedAs: [],
  },
  {
    id: 2856497,
    title: 'name',
    creator: 'Yoyon Pujiyono',
    file: 'noun_name_2856497.svg',
    usedAs: ['noun_name_2856497.svg'],
  },
  {
    id: 5498011,
    title: 'navigation menu',
    creator: 'Gregor Cresnar',
    file: 'noun-navigation-menu-5498011.svg',
    usedAs: ['NavigationMenuIcon'],
  },
  {
    id: 1571006,
    title: 'Network',
    creator: 'Three Six Five',
    file: 'noun_Network_1571006.svg',
    usedAs: ['NetworkIcon'],
  },
  {
    id: 2762314,
    title: 'open book',
    creator: 'b farias',
    file: 'noun-open-book-2762314.svg',
    usedAs: [],
  },
  {
    id: 2762478,
    title: 'open book',
    creator: 'b farias',
    file: 'noun-open-book-2762478.svg',
    usedAs: ['BookIcon'],
  },
  {
    id: 6871999,
    title: 'Pen',
    creator: 'LAFS',
    file: 'noun-pen-6871999.svg',
    usedAs: ['PenIcon'],
  },
  {
    id: 1809808,
    title: 'Plus',
    creator: 'sumhi_icon',
    file: 'noun-plus-1809808.svg',
    usedAs: ['PlusIcon'],
  },
  {
    id: 4621962,
    title: 'progressing',
    creator: 'Laura',
    file: 'noun_progressing_4621962.svg',
    usedAs: [],
  },
  {
    id: 3738525,
    title: 'scene',
    creator: 'Muslim,-',
    file: 'noun-scene-3738525.svg',
    usedAs: [],
  },
  {
    id: 7514150,
    title: 'setting',
    creator: 'Icon Master',
    file: 'noun-setting-7514150.svg',
    usedAs: ['SettingsIcon'],
  },
  {
    id: 4927881,
    title: 'Settings',
    creator: 'Mohamed Salah Hajji',
    file: 'noun_Settings_4927881.svg',
    usedAs: ['SlidersIcon'],
  },
  {
    id: 5497891,
    title: 'side navigation',
    creator: 'Gregor Cresnar',
    file: 'noun-side-navigation-5497891.svg',
    usedAs: ['SideNavigationIcon'],
  },
  {
    id: 7247484,
    title: 'sketch',
    creator: 'Corner Pixel',
    file: 'noun-sketch-7247484.svg',
    usedAs: [],
  },
  {
    id: 8143942,
    title: 'Sliders',
    creator: 'Skena Grafis',
    file: 'noun_Sliders_8143942.svg',
    usedAs: [],
  },
  {
    id: 6546320,
    title: 'stack books',
    creator: 'Dicky Prayudawanto',
    file: 'noun-stack-books-6546320.svg',
    usedAs: ['BookshelfIcon'],
  },
  {
    id: 569575,
    title: 'Stop',
    creator: 'Isma Ruiz',
    file: 'noun-stop-569575.svg',
    usedAs: ['StopIcon'],
  },
  {
    id: 7307076,
    title: 'storyboard',
    creator: 'ajat sudrajat',
    file: 'noun-storyboard-7307076.svg',
    usedAs: [],
  },
  {
    id: 7655500,
    title: 'storyboard',
    creator: 'Fahrul Saputra',
    file: 'noun-storyboard-7655500.svg',
    usedAs: ['StoryboardIcon'],
  },
  {
    id: 4050981,
    title: 'tarot',
    creator: 'Rafiico Creative Studio',
    file: 'noun_tarot_4050981.svg',
    usedAs: ['noun_tarot_4050981.svg'],
  },
  {
    id: 8002193,
    title: 'write',
    creator: 'Vector Place',
    file: 'noun-write-8002193.svg',
    usedAs: ['WriteIcon'],
  },
  {
    id: 6152090,
    title: 'write book',
    creator: 'Ayub Irawan',
    file: 'noun-write-book-6152090.svg',
    usedAs: ['WriteBookIcon'],
  },
])

/** Icon components drawn for inksprite itself, which credit nobody. */
export const OWN_ICONS = Object.freeze([
  'CardsIcon',
  'CloudIcon',
  'CommentIcon',
  'DatabaseIcon',
  'ExtensionsIcon',
  'RetryIcon',
  'SendIcon',
  'SpeakerIcon',
  'TerminalIcon',
])

/**
 * An icon's page on the Noun Project.
 * @param {number} id
 * @returns {string}
 */
export function iconUrl(id) {
  return `https://thenounproject.com/icon/${id}/`
}
