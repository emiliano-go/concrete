---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-18-user-rpc-gate-answer

[English](2026-12-18-user-rpc-gate-answer.md) | 中文

## 概述

在持久化的用户消息来源上标记门控回答。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

已有记录仍然有效：该标记是可选的，只出现在门控界面发送的用户提示上。不认识它的读取方会把消息当作普通用户消息处理，这是安全的回退；引擎只按消息内容消费，不读取该标记。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/client/ui-rebar/tests/gateAnswer.client.spec.ts packages/client/ui-rebar/tests/gate.client.spec.tsx：11 个测试通过。

<a id="dev-note"></a>
## 开发备注

无。
