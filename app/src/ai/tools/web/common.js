/**
 * @module ai/tools/web/common
 * @description What the web tools share: their names, their limits, and when they are offered.
 */

import { readerInUse, readingAllowed, serviceInUse } from '@/web/config.js'
import { siteOf } from '@/web/addresses.js'
import { useWebSearch } from '@/composables/useWebSearch.js'
import { useApplicationState } from '@/composables/useApplicationState'

/** The group the web tools are switched by. */
export const WEB_GROUP = 'web'

/** The search's name. */
export const WEB_SEARCH = 'web_search'

/** The page read's name, which Save to project keeps a result of. */
export const READ_WEB_PAGE = 'read_web_page'

/** The page save's name, which asks the writer before it runs. */
export const SAVE_WEB_PAGE = 'save_web_page'

/** How long a web call may take: a page read through a service can take thirty seconds. */
export const WEB_TIMEOUT_MS = 60000

/**
 * How long a save may take: a big PDF is a long download, and its text is
 * read out before it lands.
 */
export const SAVE_TIMEOUT_MS = 180000

/** What a call says when no service can search. */
export const NOT_SET_UP = {
  error: 'Web search is not set up. The writer sets it up in Settings › Extensions › Web.',
}

/**
 * Whether the web tools can be offered: the Web search extension is on, as
 * it is unless the writer switched it off, and something here reads a page,
 * a service set up to search or, in the desktop app, the app itself.
 *
 * @returns {boolean}
 */
export function webSearchOffered() {
  return useApplicationState().webSearch.value && Boolean(readerInUse())
}

/**
 * Whether one of the web's tools can be offered where the web is: the
 * search only with a service to search, the rest wherever a page is read.
 *
 * @param {string} name
 * @returns {boolean}
 */
export function webToolOffered(name) {
  return name !== WEB_SEARCH || Boolean(serviceInUse())
}

/** How many places at home one read is asked about, a redirect leading to the next. */
const MOST_HOME_STEPS = 3

/** What the model is told of an address at home while reading there is off. */
export const LOCAL_OFF = {
  error:
    'Reading pages on this computer and its network is switched off. The writer changes it in Settings › Extensions › Web.',
}

/**
 * Fetch an address as far as the writer allows: only on the web, unless they
 * typed it or always allow its site; and where it turns out to lead to their
 * own computer or network, which a name of their own can without looking as
 * if it does, they are asked, and it is fetched if they say so. Always allow
 * is for the address's site, as it is for a page read.
 *
 * @template T
 * @param {import('../registry.js').ToolContext|undefined} context
 * @param {string} url
 * @param {(home: boolean|string[]) => Promise<T>} fetching - Told where at
 *   home it may lead: anywhere, or the sites always allowed
 * @returns {Promise<T>}
 */
export async function whereverAllowed(context, url, fetching) {
  let allowed = context?.mayLeadHome?.() ?? []
  // A step at home is asked about as it is met; a few, and no more.
  for (let asked = 0; ; asked++) {
    try {
      return await fetching(allowed)
    } catch (error) {
      const refused = /** @type {any} */ (error)
      if (allowed === true || !refused?.home || !context?.approve) throw error
      if (asked === MOST_HOME_STEPS || readingAllowed().localOff) throw error
      // The step that was refused, which a redirect makes another place than
      // the address: that is what is asked about, and all that is allowed.
      const at = siteOf(url)
      const site = refused.site || at
      if (!site || allowed.includes(site)) throw error
      const decision = await context.approve(
        site === at
          ? `${url} is on this computer or its network. Read it?`
          : `${url} leads to ${site}, on this computer or its network. Read it?`,
        site
      )
      if (decision === 'deny') throw error
      if (decision === 'always') useWebSearch().allowSite(site)
      allowed = [...allowed, site]
    }
  }
}
