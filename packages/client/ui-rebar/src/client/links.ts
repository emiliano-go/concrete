/**
 * External link hygiene for dashboard rows.
 *
 * Item URLs come from MCP servers, records and integrations - data the
 * dashboard does not author. React writes an `href` verbatim, so a
 * `javascript:` destination would run in the dashboard's own origin when the
 * owner clicked it. Only an absolute HTTP(S) URL is a link; everything else
 * renders as text.
 */

/**
 * The href a dashboard may render for an untrusted URL.
 * @param value - the URL as the data source sent it.
 * @returns the absolute URL when it is HTTP(S), otherwise undefined.
 */
export function externalHref(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch {
    // Relative and unparsable destinations cannot be vouched for.
    return undefined
  }
}
