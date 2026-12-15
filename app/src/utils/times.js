/**
 * @module utils/times
 * @description Times as a row keeps them: milliseconds since 1970.
 *
 * A row from another device may hold any number as a time. A time past the
 * year 9999 is still a date, but the desktop library would write it into a
 * file's front matter with a sign and six figures, which reads back as no
 * date at all, and the file as one with no id. So a time is only taken as
 * one up to the end of that year.
 */

/** The last moment a time is taken for: the end of the year 9999. */
export const LATEST_TIME = Date.UTC(10000, 0, 1) - 1

/**
 * Whether a value is a time a row can keep: a whole number of milliseconds
 * from 1970 to the end of the year 9999.
 *
 * @param {unknown} value
 * @returns {value is number}
 */
export function isTime(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LATEST_TIME
}
