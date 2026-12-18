/**
 * Values from a tool's structured result, read without trusting their shape.
 *
 * A server's metadata is JSON of unknown shape: one field may be a string on
 * one build and a number on the next, and a tool may record nothing at all.
 * These narrow a value to the shape a row can draw and answer empty for
 * everything else, so a row never decides what happened by crashing on a field
 * it did not expect.
 */

/**
 * A JSON object, or null for anything else.
 * @param value - a value from a call's metadata, of unknown shape.
 * @returns the value as a record, or null when it is not one.
 */
export function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object') return null
  if (value === null) return null
  if (Array.isArray(value)) return null
  return value as Record<string, unknown>
}

/**
 * A string, or '' for a value that is not one.
 * @param value - a field of unknown type.
 * @returns the field when it is a string, else ''.
 */
export function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * An array, or an empty one for a value that is not one.
 * @param value - a field of unknown type.
 * @returns the field when it is an array, else [].
 */
export function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}
