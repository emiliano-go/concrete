---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-18-user-rpc-gate-answer

English | [中文](2026-12-18-user-rpc-gate-answer.zh.md)

## Summary

Marks a gate answer on the durable user message source.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-18-user-rpc-gate-answer
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "50b9bdae08832fe0c3b8e9976a68d04064161b8b74b03c67c8fa96c4631af23e"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "119498fe6184dd85c5fb21de87aaab9fbbcb77f524a31524968a2fbe9953788d"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "0dabd0001fbb47c3a8e0d4e593710157f033da1235b754d135cd6127ab3f2512"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "c820c9defbb27f1c16fe3e9e1adb8a1cf4ab3582da0c0ae35f054caed03e5a5a"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid: the marker is optional and appears only on a user prompt the gate UI sent. A reader that does not know it keeps the message as an ordinary user message, which is the safe fallback, and the engine consumes the message by its content, never by this marker.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/client/ui-rebar/tests/gateAnswer.client.spec.ts packages/client/ui-rebar/tests/gate.client.spec.tsx: 11 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
