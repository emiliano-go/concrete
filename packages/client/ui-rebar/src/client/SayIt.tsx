/**
 * A phrase the page offers to put in the composer.
 *
 * Every page here is read only, so the one thing a reader can do is start a
 * sentence. When the composer is not mounted to take the text, it is copied
 * instead and the page says so.
 */
import { useState } from 'react'
import { closePage } from './pagesRoute.ts'
import { sendDraft } from './pagesBridge.ts'
import css from './Pages.module.css'

/**
 * Put text on the clipboard.
 * @param value - what to copy.
 * @returns whether it landed.
 */
async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}

/**
 * The phrase you would say, with a way to start saying it.
 * @param props - the phrase and nothing else.
 * @returns the callout, which copies when the composer is not there to take it.
 */
export function SayIt({ sample }: { sample: string }) {
  const [note, setNote] = useState('')
  if (sample === '') return null
  const use = (): void => {
    if (sendDraft(sample)) {
      closePage()
      return
    }
    void copyText(sample).then((ok) => {
      setNote(ok ? 'copied, paste it in' : 'could not copy')
      window.setTimeout(() => { setNote('') }, 2200)
    })
  }
  return (
    <div className={css.callout}>
      <span className={css.quote}>
        Say <q>{sample}</q>
      </span>
      {note === '' ? null : <span className={css.hint}>{note}</span>}
      <button type="button" className={`${css.action} ${css.primary}`} onClick={use}>
        Put in the editor
      </button>
    </div>
  )
}
