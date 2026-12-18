import { describe, expect, it } from 'vitest'
import { externalHref } from '../src/client/links.ts'

describe('externalHref', () => {
  it('keeps an absolute http(s) destination', () => {
    expect(externalHref('https://canvas.example.edu/courses/1')).toBe('https://canvas.example.edu/courses/1')
    expect(externalHref('http://127.0.0.1:9000/x')).toBe('http://127.0.0.1:9000/x')
  })

  it('refuses executable, embedded and relative destinations', () => {
    for (const value of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'blob:https://example.com/id',
      '//evil.example/x',
      '/relative/path',
      'not a url',
      '',
      undefined,
      42,
    ]) {
      expect(externalHref(value)).toBeUndefined()
    }
  })
})
