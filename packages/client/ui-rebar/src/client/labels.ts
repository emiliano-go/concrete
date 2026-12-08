/**
 * Display names.
 *
 * The store keeps keys and the model writes lowercase sentences. A page reads
 * better with its labels capitalised, so these helpers change what is drawn and
 * never what is stored or looked up.
 */

/**
 * Capitalise the first letter and leave the rest of the word alone.
 * @param text - the text.
 * @returns the text with its first letter in upper case, or '' for ''.
 */
export function title(text: string): string {
  const trimmed = text.trim()
  if (trimmed === '') return ''
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

/**
 * A key as words. `triangle_probe` reads Triangle Probe.
 * @param key - a tool or field name.
 * @returns the same name with spaces and capitals.
 */
export function words(key: string): string {
  return key
    .split('_')
    .filter((part) => part !== '')
    .map((part) => title(part))
    .join(' ')
}

/** Words that stay lowercase inside a title. */
const SMALL = ['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to']

/**
 * A heading in title case, with the small words left alone.
 * @param text - the heading.
 * @returns something like `People and Work`.
 */
export function titleCase(text: string): string {
  return text
    .split(' ')
    .map((word, index) => {
      const lower = word.toLowerCase()
      if (index > 0 && SMALL.includes(lower)) return lower
      return title(word)
    })
    .join(' ')
}
