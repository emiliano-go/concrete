/**
 * Browser half of the REBAR UI plugin.
 *
 * Two jobs. In the transcript, REBAR traces render as a decision flowchart with
 * gate buttons and cited sources, and the math tools typeset their results. Out
 * of the transcript, rebar gets a page layer of its own: one addressable page
 * per Host surface, reachable by hash so a link can be shared and the back
 * button works. Those pages read the Host directly, never a model.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only Context merges for the services and slots this plugin uses.
import type {} from '@deepseek-ai/dsh-api-remote-access/client'
import type {} from '@deepseek-ai/dsh-schedule/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import { AutoWebChip } from './AutoWebChip.tsx'
import { GateChip } from './GateChip.tsx'
import { gateAnswerDefinition } from './gateAnswer.ts'
import { CODE_SERVER_PREFIX, CODE_TOOLS, CodeToolView } from './CodeToolView.tsx'
import { MATH_SERVER_PREFIX, MATH_TOOLS, MathToolView } from './MathToolView.tsx'
import { RebarTools } from './RebarTools.tsx'
import { PipelineChip } from './PipelineChip.tsx'
import { PipelinePanel } from './PipelinePanel.tsx'
import { RebarPages } from './RebarPages.tsx'
import { DASHBOARD_PANEL_ID, registerSidebarToggle } from './pagesRoute.ts'
import { DashboardIcon } from './DashboardIcon.tsx'
import { RebarRouteSync, type RebarRouteSyncProps } from './RebarRouteSync.tsx'
import { RebarTraceBody } from './RebarTraceBody.tsx'
import { SHELL_TOOLS, ShellToolView } from './ShellToolView.tsx'
import { readCapabilities, readMeetings, readMemory, readTools } from './organ.ts'
import { setSource, asRows, modelRows, pluginRows, unwrap } from './sources.ts'
import { MermaidFence } from './MermaidFence.tsx'

export {
  RebarAnswerCard,
  formatEngineMeta,
  formatSourceLabel,
  groundingMeta,
  type GroundingVerdict,
  type RebarAnswerCardProps,
  type RebarQuoteSource,
  type RebarVerbatimQuote,
} from './RebarAnswerCard.tsx'
export {
  RebarAbstainCard,
  DEFAULT_ABSTAIN_ACTIONS,
  describeAbstention,
  type AbstainActionId,
  type RebarAbstainAction,
  type RebarAbstainCardProps,
} from './RebarAbstainCard.tsx'
export {
  AnswerChips,
  HANDOFF_HINT,
  answerChipGroups,
  chipSend,
  runSilentChip,
  type AnswerChipAction,
  type AnswerChipGroups,
  type ChipContinuation,
} from './AnswerChips.tsx'
export {
  PersonalOcrCard,
  fetchOcrStatus,
  trainPersonalOcr,
  type PersonalOcrStatus,
} from './PersonalOcrCard.tsx'
export { RebarTraceBody } from './RebarTraceBody.tsx'
export { RebarTools, type RebarToolsProps } from './RebarTools.tsx'
export { RebarPages } from './RebarPages.tsx'
export { RebarPagesChip } from './RebarPagesChip.tsx'
export {
  DASHBOARD_LAYOUT_KEY,
  DEFAULT_DASHBOARD_LAYOUT,
  loadDashboardLayout,
  saveDashboardLayout,
  resetDashboardLayout,
  toggleWidgetVisibility,
  moveWidget,
  toggleWidgetZone,
  type DashboardLayout,
  type DashboardWidgetConfig,
  type DashboardWidgetId,
  type DashboardZone,
} from './dashboardLayout.ts'

/** Required browser services: the slot registry, and the Host remotes it reads. */
export const inject = ['slots', 'uiConversation', 'remote', 'remoteAccess', 'remote.schedule', 'remote.models', 'remote.pluginManager', 'layout']

/** The slot surface, as this plugin uses it. */
interface SlotRegistry {
  inject: (name: string, register: () => unknown) => () => void
  register: (spec: never, component: never) => unknown
}

/** Register the REBAR trace body and the diagram fences while the Host serves the browser roster. */
export function apply(ctx: ClientContext): void {
  const slots = ctx.slots as unknown as SlotRegistry

  // A gate answer is a real user message the person did not type; its row is
  // claimed and published hidden instead of reading as a chat bubble.
  ctx.effect(() => ctx.uiConversation.events.register(gateAnswerDefinition), 'ui-rebar: gate answers stay out of Chat')
  ctx.effect(() => slots.inject('conversation.chat.reasoning.body', () => ctx.slots.register({
    name: 'conversation.chat.reasoning.body',
    priority: 50,
  } as never, RebarTraceBody as never)), 'ui-rebar: reasoning body override')
  // The math model answers in LaTeX and Lean; its row typesets the result
  // instead of printing it as source. Every other tool keeps the generic row.
  for (const tool of MATH_TOOLS) {
    ctx.effect(() => slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview', key: `${MATH_SERVER_PREFIX}${tool}`,
    } as never, MathToolView as never)), `ui-rebar: ${tool} row`)
  }
  // The code model answers in Markdown with structured facts beside it; its
  // row states the verdict and typesets the result. Every other tool keeps the
  // generic row.
  for (const tool of CODE_TOOLS) {
    ctx.effect(() => slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview', key: `${CODE_SERVER_PREFIX}${tool}`,
    } as never, CodeToolView as never)), `ui-rebar: ${tool} row`)
  }
  // The shell is the workspace's write surface, so it gets a row that names
  // the operation, the directory, and the recorded diff. Priority shadows the
  // generic Bash row in a Rebar profile; a composition without ui-rebar keeps it.
  for (const tool of SHELL_TOOLS) {
    ctx.effect(() => slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview', key: tool, priority: -10,
    } as never, ShellToolView as never)), `ui-rebar: ${tool} row`)
  }
  for (const lang of ['diagram', 'mermaid']) {
    ctx.effect(() => slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
      name: 'conversation.chat.markdown.fence', key: lang,
      id: `@deepseek-ai/dsh-client-ui-rebar/${lang}`,
    } as never, MermaidFence as never)), `ui-rebar: ${lang} fence`)
  }
  // The gate belongs to the Turn that asked, so it rides that Turn's footer
  // instead of the composer row, which stays reserved for input controls.
  ctx.effect(() => slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
    name: 'conversation.chat.turnTail',
    id: '@deepseek-ai/dsh-client-ui-rebar/gate',
    order: 5,
  } as never, GateChip as never)), 'ui-rebar: gate buttons')
  ctx.effect(() => slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: '@deepseek-ai/dsh-client-ui-rebar/autoweb',
    order: 10,
  } as never, AutoWebChip as never)), 'ui-rebar: auto-web switch')
  ctx.effect(() => slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: '@deepseek-ai/dsh-client-ui-rebar/tools',
    order: 20,
  } as never, RebarTools as never)), 'ui-rebar: tool picker')
  // Pipeline mode is one switch beside the other composer chips. On, the dock
  // above the input carries the builder; off, nothing is drawn and the chat
  // input is untouched.
  ctx.effect(() => slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: '@deepseek-ai/dsh-client-ui-rebar/pipeline',
    order: 30,
  } as never, PipelineChip as never)), 'ui-rebar: pipeline mode switch')
  ctx.effect(() => slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: '@deepseek-ai/dsh-client-ui-rebar/pipeline-builder',
    order: 5,
  } as never, PipelinePanel as never)), 'ui-rebar: pipeline builder')
  // The dashboard is a main panel, like Plugins and Automation tasks: it sits
  // in the chat space and keeps the sidebar beside it.
  ctx.effect(() => slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: DASHBOARD_PANEL_ID,
  } as never, RebarPages as never)), 'ui-rebar: dashboard panel')
  ctx.effect(() => slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: DASHBOARD_PANEL_ID,
    order: -10,
    label: () => 'Dashboard',
  } as never, DashboardIcon as never)), 'ui-rebar: dashboard panel entry')
  ctx.effect(() => slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: '@deepseek-ai/dsh-client-ui-rebar/route-sync',
    order: 40,
    inject: (): RebarRouteSyncProps => ({
      layout: {
        selectPanel: (panelId) => {
          ctx.layout.selectPanel(panelId === null ? null : panelId as never)
        },
        activePanelId: () => ctx.layout.panelInfo.getSnapshot().activePanelId,
        subscribePanel: listener => ctx.layout.panelInfo.subscribe(listener),
      },
    }),
  } as never, RebarRouteSync as never)), 'ui-rebar: dashboard routing')
  // The Host's own surfaces, which the pages read. A page never asks a model
  // anything: where a surface needs an access scope, the reader is published
  // while that scope is open and withdrawn when it closes.
  ctx.effect(() => ctx.remoteAccess.whenAccess('schedule/catalog', function* () {
    setSource('schedule', async () => asRows(unwrap(await ctx.remote.schedule.catalog())))
    yield () => { setSource('schedule', undefined) }
  }), 'ui-rebar: the Host calendar')
  ctx.effect(() => {
    setSource('meetings', () => readMeetings())
    return () => { setSource('meetings', undefined) }
  }, 'ui-rebar: the organ meetings')
  ctx.effect(() => {
    setSource('records', () => readTools())
    return () => { setSource('records', undefined) }
  }, 'ui-rebar: every tracked table')
  ctx.effect(() => {
    setSource('capabilities', () => readCapabilities())
    return () => { setSource('capabilities', undefined) }
  }, 'ui-rebar: the declared capabilities')
  ctx.effect(() => {
    setSource('memory', () => readMemory())
    return () => { setSource('memory', undefined) }
  }, 'ui-rebar: what the organ remembers')
  ctx.effect(() => ctx.remoteAccess.whenAccess('pluginManager/listBundles', function* () {
    setSource('plugins', async () => pluginRows(unwrap(await ctx.remote.pluginManager.listPlugins())))
    yield () => { setSource('plugins', undefined) }
  }), 'ui-rebar: the Host plugins')
  ctx.effect(() => {
    setSource('models', async () => modelRows(unwrap(await ctx.remote.models.catalog())))
    return () => { setSource('models', undefined) }
  }, 'ui-rebar: the Host models')
  // The dashboard mounts collapsed to the rail when present; wire that toggle.
  registerSidebarToggle(() => { ctx.layout.toggleSidebar() })
}
