/**
 * The dashboard's visual invariants as CSS text. jsdom has no layout, so these
 * read the declarations the polish depends on: state notices that differ by
 * state, a legible type floor, hit areas at the pointer minimum, a focus ring
 * on every control, hover only where a pointer can hover, and ink that comes
 * from theme aliases rather than opacity.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../src/client/${name}`, import.meta.url)), 'utf8')

/** Declarations of the first rule whose selector list contains `selector`. */
function declarationsFor(source: string, selector: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (match[1] ?? '').split(',').map(part => part.trim())
    if (!selectors.includes(selector)) continue
    return (match[2] ?? '').split(';').map(part => part.trim()).filter(Boolean)
  }
  throw new Error(`no \`${selector}\` rule`)
}

/** Every `:hover` selector with no `(hover: hover)` query above it. */
function unguardedHovers(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const open: string[] = []
  const unguarded: string[] = []
  let pending = ''
  for (const character of text) {
    if (character === '{') {
      const selector = pending.trim().replace(/\s+/g, ' ')
      const pointer = selector.includes('(hover: hover)') || open.some(entry => entry.includes('(hover: hover)'))
      if (selector.includes(':hover') && !pointer) unguarded.push(selector)
      open.push(selector)
      pending = ''
    } else if (character === '}' || character === ';') {
      if (character === '}') open.pop()
      pending = ''
    } else {
      pending += character
    }
  }
  return unguarded
}

/** The px size a declaration names, so the floor can be asserted. */
function fontSizeOf(source: string, selector: string): number {
  const declaration = declarationsFor(source, selector).find(entry => entry.startsWith('font-size:'))
  const size = /(\d+(?:\.\d+)?)px/.exec(declaration ?? '')
  if (size === null) throw new Error(`no px font-size on \`${selector}\``)
  return Number(size[1])
}

const pages = (): string => read('Pages.module.css')

describe('dashboard state notices', () => {
  it('marks a read in flight with one breathing dot, not a static sentence', () => {
    for (const selector of [".empty[data-state='loading']", ".empty[data-state='waiting']"]) {
      expect(declarationsFor(pages(), selector)).toEqual(expect.arrayContaining([
        'display: flex',
        'align-items: center',
        'justify-content: center',
      ]))
    }
    expect(declarationsFor(pages(), ".empty[data-state='loading']::before")).toEqual(expect.arrayContaining([
      'content: \'\'',
      'animation: page-breathe 1.15s ease-in-out infinite',
    ]))
  })

  it('gives a failure the error edge instead of the empty page look', () => {
    expect(declarationsFor(pages(), ".empty[data-state='error']")).toEqual(expect.arrayContaining([
      'border: 1px solid var(--dsw-alias-state-error-primary)',
      'color: var(--dsw-alias-state-error-primary)',
      'text-align: left',
    ]))
  })

  it('settles the breathing dot for a reader who asked for stillness', () => {
    const text = pages().replace(/\/\*[\s\S]*?\*\//g, ' ')
    const query = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(text)
    expect(query).not.toBeNull()
    expect(query?.[1]).toContain('animation: none')
  })
})

describe('dashboard type and targets', () => {
  it('keeps metadata at or above the 11px legibility floor', () => {
    for (const selector of ['.toolBadge', '.toolNoTable', '.chip']) {
      expect(fontSizeOf(pages(), selector)).toBeGreaterThanOrEqual(11)
    }
  })

  it('gives every small control the 24px pointer target', () => {
    for (const selector of ['.linkChip', '.proactiveMiniButton']) {
      expect(declarationsFor(pages(), selector)).toContain('min-height: 24px')
    }
    // The switch keeps its 34x20 track and extends only the hit area.
    expect(declarationsFor(pages(), '.switch::after')).toEqual(expect.arrayContaining([
      'position: absolute',
      'inset: -4px -2px',
    ]))
  })

  it('lets a long tool name take two lines before it ellipsizes', () => {
    expect(declarationsFor(pages(), '.toolName')).toEqual(expect.arrayContaining([
      '-webkit-line-clamp: 2',
      'overflow-wrap: anywhere',
    ]))
  })
})

describe('dashboard interaction affordances', () => {
  it('draws a focus ring on every control that can take focus', () => {
    const source = pages()
    const ringed = new Set<string>()
    const text = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
    for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!(match[2] ?? '').includes('outline:')) continue
      for (const selector of (match[1] ?? '').split(',')) {
        for (const name of selector.matchAll(/\.([A-Za-z0-9_]+)/g)) ringed.add(name[1] ?? '')
      }
    }
    for (const control of ['crumbLink', 'action', 'primary', 'calCell', 'calStep', 'proactiveMiniButton', 'linkChip', 'switch', 'tab', 'door']) {
      expect(ringed, `${control} has no focus ring`).toContain(control)
    }
  })

  it('leaves hover to devices that have a pointer', () => {
    expect(unguardedHovers(pages())).toEqual([])
    expect(unguardedHovers(read('RebarTrace.module.css'))).toEqual([])
  })

  it('gives every focus ring a colour to fall back to', () => {
    // --dsw-focus-ring-color is not defined globally; an outline that reads it
    // without a fallback is an invalid declaration, and the ring disappears.
    for (const name of ['Pages.module.css', 'RebarTrace.module.css', 'CodeTool.module.css', 'MathTool.module.css']) {
      const outlines = [...read(name).matchAll(/outline:[^;]*;/g)].map(match => match[0])
      for (const outline of outlines.filter(entry => entry.includes('--dsw-focus-ring-color'))) {
        expect(outline, `${name}: ${outline}`).toMatch(/--dsw-focus-ring-color,/)
      }
    }
  })
})

describe('tool rows keep theme ink', () => {
  it('has no opacity-based text in the code or math row', () => {
    for (const name of ['CodeTool.module.css', 'MathTool.module.css']) {
      expect(read(name)).not.toMatch(/\bopacity\s*:/)
    }
  })

  it('takes its radii from the design token', () => {
    for (const name of ['CodeTool.module.css', 'MathTool.module.css']) {
      expect(read(name)).not.toMatch(/border-radius:\s*\d/)
    }
  })
})
