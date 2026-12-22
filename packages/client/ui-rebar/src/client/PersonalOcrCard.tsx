/**
 * Personal OCR Self-Trainer Panel: lets the user drop or select an image of
 * handwritten notes, enter or edit the corrected text, and train the local
 * OCR model via `POST /v1/rebar/ocr/train`, while showing live status from
 * `GET /v1/rebar/ocr/status`.
 */
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from 'react'
import { ORGAN_ORIGIN, ORGAN_UI_HEADERS } from './organ.ts'
import css from './PersonalOcrCard.module.css'

/** Live status returned by `GET /v1/rebar/ocr/status`. */
export interface PersonalOcrStatus {
  readonly samples: number
  readonly rules: number
}

function parseStatus(body: unknown): PersonalOcrStatus {
  if (typeof body !== 'object' || body === null) return { samples: 0, rules: 0 }
  const data = body as Record<string, unknown>
  const samples = typeof data.samples === 'number' && Number.isFinite(data.samples)
    ? data.samples
    : (typeof data.samples_trained === 'number' && Number.isFinite(data.samples_trained) ? data.samples_trained : 0)
  const rules = typeof data.rules === 'number' && Number.isFinite(data.rules)
    ? data.rules
    : (typeof data.learned_rules === 'number' && Number.isFinite(data.learned_rules) ? data.learned_rules : 0)
  return { samples, rules }
}

/** Fetch current Personal OCR training status. */
export async function fetchOcrStatus(signal?: AbortSignal): Promise<PersonalOcrStatus> {
  const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/ocr/status`, {
    headers: { ...ORGAN_UI_HEADERS },
    ...(signal === undefined ? {} : { signal }),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return parseStatus(await response.json())
}

/** Submit one handwritten note sample + corrected text to train Personal OCR. */
export async function trainPersonalOcr(payload: {
  readonly imageBase64: string
  readonly imageName: string
  readonly correctedText: string
}): Promise<PersonalOcrStatus> {
  const response = await fetch(`${ORGAN_ORIGIN}/v1/rebar/ocr/train`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...ORGAN_UI_HEADERS,
    },
    body: JSON.stringify({
      image_base64: payload.imageBase64,
      image_name: payload.imageName,
      corrected_text: payload.correctedText,
    }),
  })
  if (!response.ok) throw new Error(`Train failed (HTTP ${response.status})`)
  return parseStatus(await response.json())
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '')
    }
    reader.onerror = () => { reject(new Error('Could not read image file')) }
    reader.readAsDataURL(file)
  })
}

export const PersonalOcrCard = memo(function PersonalOcrCard(): ReactElement {
  const [status, setStatus] = useState<PersonalOcrStatus | null>(null)
  const [imageName, setImageName] = useState('')
  const [imageBase64, setImageBase64] = useState('')
  const [correctedText, setCorrectedText] = useState('')
  const [dragging, setDragging] = useState(false)
  const [training, setTraining] = useState(false)
  const [feedback, setFeedback] = useState<{ readonly text: string; readonly error: boolean } | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetchOcrStatus(controller.signal)
      .then((next) => { setStatus(next) })
      .catch(() => { /* organ may be offline; leave status unset */ })
    return () => { controller.abort() }
  }, [])

  const loadFile = useCallback((file: File | undefined) => {
    if (file === undefined) return
    setFeedback(null)
    void readFileAsDataUrl(file)
      .then((dataUrl) => {
        setImageName(file.name)
        setImageBase64(dataUrl)
      })
      .catch((err: unknown) => {
        setFeedback({ text: err instanceof Error ? err.message : 'Failed to load image', error: true })
      })
  }, [])

  const handleOpenPicker = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleFileChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    loadFile(event.target.files?.[0])
  }, [loadFile])

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(true)
  }, [])

  const handleDragLeave = useCallback(() => {
    setDragging(false)
  }, [])

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    loadFile(event.dataTransfer.files?.[0])
  }, [loadFile])

  const handleTextChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => {
    setCorrectedText(event.target.value)
  }, [])

  const handleTrain = useCallback(() => {
    const trimmed = correctedText.trim()
    if (imageBase64 === '' || trimmed === '' || training) return
    setTraining(true)
    setFeedback(null)
    void trainPersonalOcr({
      imageBase64,
      imageName: imageName || 'handwritten-note.png',
      correctedText: trimmed,
    })
      .then((next) => {
        setStatus(next)
        setFeedback({ text: 'Saved sample & updated OCR rules.', error: false })
        setCorrectedText('')
        setImageName('')
        setImageBase64('')
      })
      .catch((err: unknown) => {
        setFeedback({ text: err instanceof Error ? err.message : 'Training failed', error: true })
      })
      .finally(() => {
        setTraining(false)
      })
  }, [correctedText, imageBase64, imageName, training])

  const canTrain = imageBase64 !== '' && correctedText.trim() !== '' && !training

  return (
    <section className={css.card} data-rebar-personal-ocr aria-label="Personal OCR">
      <div className={css.head}>
        <h2 className={css.title}>Personal OCR</h2>
        <span className={css.status} data-rebar-ocr-status>
          {status === null
            ? 'Local handwriting trainer'
            : `${status.samples} ${status.samples === 1 ? 'sample' : 'samples'} · ${status.rules} ${status.rules === 1 ? 'rule' : 'rules'}`}
        </span>
      </div>

      <div
        role="button"
        tabIndex={0}
        className={dragging ? `${css.dropzone} ${css.dropzoneActive}` : css.dropzone}
        onClick={handleOpenPicker}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <span className={css.dropLabel}>
          {imageName === '' ? 'Drop or select a handwritten note image' : imageName}
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className={css.fileInput}
          onChange={handleFileChange}
          aria-label="Select handwritten note image"
        />
      </div>

      <textarea
        className={css.textarea}
        value={correctedText}
        onChange={handleTextChange}
        placeholder="Enter or edit the corrected text for this note..."
        aria-label="Corrected note text"
      />

      <div className={css.actions}>
        <button
          type="button"
          className={css.trainBtn}
          disabled={!canTrain}
          onClick={handleTrain}
        >
          {training ? 'Training...' : 'Train OCR'}
        </button>
        {feedback === null ? null : (
          <span className={feedback.error ? `${css.feedback} ${css.feedbackError}` : css.feedback}>
            {feedback.text}
          </span>
        )}
      </div>
    </section>
  )
})
