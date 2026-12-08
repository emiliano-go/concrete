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

/** Names that are spelled in capitals rather than merely capitalised. */
const ACRONYMS = ['crm']

/**
 * A tool's name as a heading. The store keeps `expenses`; a page or a list
 * shows Expenses, because a heading is not a key.
 * @param name - the registry name, such as `crm`.
 * @returns the same word, capitalised, with acronyms spelled out in capitals.
 */
export function toolName(name: string): string {
  if (name === '') return 'Tool'
  if (ACRONYMS.includes(name)) return name.toUpperCase()
  return title(name)
}
