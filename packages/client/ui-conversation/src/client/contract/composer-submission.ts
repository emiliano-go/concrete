/** Composer submission vocabulary shared by the input and settings domains. */

import type { SessionRequestId } from '@deepseek-ai/dsh-api-session-controller/types'
import type { BusyEnterBehavior } from '../../submission-settings.ts'

export type { BusyEnterBehavior } from '../../submission-settings.ts'

/** Delivery mode requested for one ordinary composer message. */
export type InputSubmitMode = BusyEnterBehavior

/** Keyboard gesture whose delivery mode the submission policy resolves. */
export type ComposerSubmitGesture = 'enter' | 'accelerated'

/** Session facts captured when a message submission starts, before asynchronous command arbitration. */
export interface MessageSubmissionState {
  readonly sessionId?: import('@deepseek-ai/dsh-session/types').SessionId
  readonly model?: { readonly provider: string; readonly name: string; readonly effort?: string }
  readonly runMode: 'default' | 'plan' | 'goal'
  readonly running: boolean
  /** Whether the Session is still blank, so this message is its first. */
  readonly newSession: boolean
  /** Agent preset id the Session records, when known. */
  readonly agentPreset?: string
}

/** Immutable occurrence and delivery intent carried by one composer attempt. */
export interface MessageSubmission {
  readonly timestamp: number
  readonly source?: 'click' | 'enter'
  readonly mode: InputSubmitMode
  readonly state?: MessageSubmissionState
  /**
   * The gate UI sent this submission on the person's behalf. Its local echo is
   * withdrawn, and the durable message source carries the same marker so Chat
   * and queue rows stay hidden after a reload while the Turn runs normally.
   */
  readonly gateAnswer?: true
  /**
   * Keep this submission out of Chat and report its Host request identity.
   * The callback runs once the submission is registered and before the prompt
   * is admitted, so a transcript Definition can recognize the durable message
   * by the `rpcId` its source records.
   */
  readonly hidden?: (requestId: SessionRequestId) => void
}
