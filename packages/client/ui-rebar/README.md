---
description: "Native REBAR surfaces for the Web client: decision-trace flowcharts, gate buttons, cited sources, typeset math and code results, and a Dashboard of the Host's own pages."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-rebar

English | [中文](README.zh.md)

## Summary

Native REBAR surfaces for the Web client. In the transcript it draws a decision trace as a flowchart beside the thinking it summarizes, puts gate buttons and cited sources on the same reasoning channel, and typesets the math and code tool results. Outside the transcript it adds a Dashboard with one addressable page per Host surface, a tool palette, an auto-web switch, and the gate chip. The shipped Web composition mounts it; a deployment that wants the generic client rendering leaves the row out.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The shipped `web-app` bundle already mounts the row, so a normal Web or Desktop launch needs no installation or enablement. The package is a client plugin: it renders what the Host and the REBAR engine already produced, and it registers no model-facing tool, prompt, or Session event.

### When to choose it

Keep the row when the reader is using the REBAR model and wants its trace, gates, records, and tool pages rendered natively. Leave it out when a deployment wants the generic client rendering, or when the local engine is not reachable: the Dashboard pages then read empty and the proxy answers `502` with the origin it tried, instead of inventing data.

### Minimal configuration

The row takes no configuration. Its two runtime knobs are environment values read by the Host half:

| Field | Default | Meaning |
|---|---|---|
| `REBAR_ORGAN_ORIGIN` | `http://127.0.0.1:8791` | Origin of the local REBAR engine the `/v1/rebar` dashboard proxy forwards to. |

The shipped row in `packages/bundle/web-app/cordis.patch.yml` is the whole mount:

```yaml
- id: ui-rebar
  name: '@deepseek-ai/dsh-client-ui-rebar'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package has two halves. The Host half (`src/index.ts`) observes `llm/stream` and computes a `[rebar-session:<id>]` marker for calls on the `rebar` provider; the listener is side-effect free today, because a prepared call is frozen and the runtime does not yet expose request-scoped header preparation, so the marker is computed and discarded. The same half registers `/v1/rebar` as an anonymous prefix route that forwards dashboard requests to the engine origin, relays the answer, and turns an unreachable or silent engine into a `502` JSON body instead of a request that never settles.

The browser half (`src/client/index.ts`) registers slots rather than pages of its own logic: the reasoning body renders the trace, each math and code tool gets a typed row, `diagram` and `mermaid` fences render as diagrams, the gate chip rides the Turn footer, the auto-web switch and tool palette sit in the composer, and the Dashboard occupies a main panel with its sidebar entry and hash routing. The Dashboard pages (`Pages*.tsx`) read Host surfaces directly through the remotes and the organ proxy; a page never asks a model anything.

| Area | Files |
|---|---|
| Host stamp and organ proxy | [`src/index.ts`](src/index.ts) |
| Slot registration and routing | [`src/client/index.ts`](src/client/index.ts), [`src/client/pagesRoute.ts`](src/client/pagesRoute.ts) |
| Trace and reasoning rendering | [`src/client/RebarTraceBody.tsx`](src/client/RebarTraceBody.tsx), [`src/client/trace.ts`](src/client/trace.ts), [`src/client/shape.ts`](src/client/shape.ts) |
| Gate and confirm state | [`src/client/GateChip.tsx`](src/client/GateChip.tsx), [`src/client/gateState.ts`](src/client/gateState.ts), [`src/client/gateAnswer.ts`](src/client/gateAnswer.ts) |
| Math and code tool rows | [`src/client/MathToolView.tsx`](src/client/MathToolView.tsx), [`src/client/CodeToolView.tsx`](src/client/CodeToolView.tsx), [`src/client/mathResult.ts`](src/client/mathResult.ts), [`src/client/codeResult.ts`](src/client/codeResult.ts) |
| Dashboard pages | [`src/client/RebarPages.tsx`](src/client/RebarPages.tsx), [`src/client/PagesHub.tsx`](src/client/PagesHub.tsx), [`src/client/organ.ts`](src/client/organ.ts) |
| Composer controls | [`src/client/RebarTools.tsx`](src/client/RebarTools.tsx), [`src/client/tools.ts`](src/client/tools.ts), [`src/client/AutoWebChip.tsx`](src/client/AutoWebChip.tsx) |

Tests live in `tests/` and run in the client and host Vitest projects: gate state and answers, labels, math result rendering, the organ proxy, page routing, slot registration, and the Session stamp.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-chat](../ui-chat/README.md) — the Chat surface whose reasoning body and Turn footer this plugin occupies.
- [ui-conversation](../ui-conversation/README.md) — the conversation events and message projection a gate answer registers with.
- [ui-tool](../ui-tool/README.md) — the tool row registry that math and code views extend.
- [ui-renderer](../ui-renderer/README.md) — the Markdown renderer behind the fence registrations.
- [Web client architecture](../../../docs/subsystems/web-client.md) — how browser plugin rows load and register slots.
- [Tool catalog](../../../docs/tool-catalog.md) — the shipped tools a palette entry can reach.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package only renders REBAR results, traces, gates, and Host pages in the browser; it registers no tool, prompt section, or Session event.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits are current package constraints, not a task backlog.

- **The tool palette trails the registry** — `src/client/tools.ts` mirrors 15 of the 27 record tools declared in `tools_registry.json`, so newer archives have no ready-made sample until each phrase is verified against the running model.
- **Dashboard pages need the local engine** — every page reads through `/v1/rebar`, so an engine that is down or silent shows the proxy's `502` and no data.
- **The Session stamp is observe-only** — the `llm/stream` listener computes the marker and discards it; header-level stamping waits for a runtime seam that exposes request-scoped header preparation to plugins.
- **Web platform only** — the client declaration is `platform: web`; a non-browser client has no slot surface for these registrations.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
