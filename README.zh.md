# Rebar

[English](README.md) | 中文

## 简介

Rebar 是 rebar 模型的 harness：一个个人模型，其规则负责路由，而 310 万参数的网络只修复这些规则拒绝的部分。Rebar 基于 DSH 与 Cordis 的谱系构建，是 Cordis 插件架构上 DeepSeek Harness 的 fork。

本检出是 [emiliano-go/dsh-rebar](https://github.com/emiliano-go/dsh-rebar)，在该谱系之外只增加了一项：`packages/client/ui-rebar` 中的 `rebar` 客户端插件。它把 harness 变成上述模型的前端。

该插件在输入区和会话中增加的内容：

- **workspace write** chip 与 **web on miss** chip，使最影响一轮风险的两个决定只需一次点击，而不是一段说明；
- **records drawer**，按工具展示模型实际存储的内容，让错误写入可见而不是靠推断；
- **tool palette**，模型全部工具集距输入区一次点击；
- 确认步骤的 **gate chip**，以人给出的答案为键；
- 一个 `rebar-trace` fenced block，渲染模型的修复 trace，使被修复的请求展示其四道门，而不是黑盒。

网络与工具包位于不同仓库：

- [emiliano-go/rebar](https://github.com/emiliano-go/rebar)：网络、语法、意图解码器、基准；
- [emiliano-go/rebar-mcp](https://github.com/emiliano-go/rebar-mcp)：33 个记录工具及其 MCP 服务器，不涉及权重。

### 数学模型

[emiliano-go/rebar-math](https://github.com/emiliano-go/rebar-math) 是同一个网络指向 Lean：它写出证明，Lean 判定，诊断回到下一轮。bundle 为它携带一行 `mcp-server-rebar-math`，因此会话看到五个工具：

| 工具 | 它是什么 |
|---|---|
| `math_ask` | 把用词句提出的问题读作它所关于的语句，然后检查它 |
| `math_status` | 安装了什么，以及每一部分所在的路径 |
| `math_check` | 通过 oracle 编译 Lean 源码 |
| `math_ladder` | 策略阶梯：搜索，不使用模型 |
| `math_prove` | 修复循环，以 Lean 作为判定者 |

`math_ask` 接收人输入的词句。它把句子读作 Lean 语句，引用它选择的读法并检查该读法，因此非正式问题也能回答，而错误的读法会以可争论的语句出现。

```sh
scripts/rebar-math-setup.sh          # clone it, then report what is missing
scripts/rebar-math-setup.sh --venv   # also build its interpreter with torch
scripts/rebar-math-setup.sh --lean   # also install Lean through elan
```

权重提交在该仓库中，因此唯一的下载是 Lean，以及微积分层级所需的 Mathlib。它在 CPU 上运行。没有该检出的机器只会让该行失败。

两个界面都会排版：trace 将其概括的思考保留在流程图上方，数学工具以 Markdown 而非 TeX 源码渲染其语句、结果与公式。

### 代码模型

[emiliano-go/rebar-code](https://github.com/emiliano-go/rebar-code) 是同一个网络指向源文件：它阅读代码库并针对它写代码。bundle 为它携带一行 `mcp-server-rebar-code`，因此会话看到八个工具：

| 工具 | 它是什么 |
|---|---|
| `code_status` | 安装了什么，以及每一部分所在的路径 |
| `code_review` | 对代码的阅读，以及其中有什么问题 |
| `code_outline` | 一个文件的形状：它的符号，按顺序，不含函数体 |
| `code_explain` | 一段代码做什么，用文字说明 |
| `code_scaffold` | 新文件的骨架，来自一个路径和一个名称 |
| `code_generate` | 根据指令，针对给定的文件写出代码 |
| `code_run` | 在有界沙箱中运行片段、测试或构建 |
| `code_search` | 在文件或目录树中搜索文本或正则 |

`code_review` 是面对不是自己写的文件时该用的那个：它按重要程度报告问题，且不改变任何东西。`code_generate` 是它背后的通用调用，另外六个是先问更窄问题的方式。

```sh
scripts/rebar-code-setup.sh          # clone it, then report what is missing
scripts/rebar-code-setup.sh --venv   # also build its interpreter with torch
scripts/rebar-code-setup.sh --update # fast-forward an existing checkout
```

网络是被固定的 `rebar` submodule，安装脚本随检出一起获取。没有该检出的机器只会让该行失败。

代码工具也会排版：结果是 Markdown，旁边的事实是判定、调用触及的文件、审查报告的问题以及 outline 列出的符号。

以下各节描述如何运行与开发 Rebar。

## 概述

Rebar（`dsh`）是一个开源 agent harness，采用由 [Cordis](https://github.com/cordiverse/cordis) 驱动的**一切皆插件**架构，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

## 开发者预览

Rebar 处于 _开发者预览_ 阶段并快速迭代。**将出现破坏兼容性的变更。**

运行本项目前请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

### 通过 `npm` 运行

安装 `Node.js`，然后运行：

```sh
npx @deepseek-ai/dsh web
```

该命令默认在 `http://127.0.0.1:3080` 启动 Web UI，并在本机启动时用默认浏览器打开。SSH 启动只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可运行服务器而不打开浏览器。参见 [Web UI 指南](docs/user/guide/index.zh.md)。

<a id="run-from-source"></a>

### 从源码运行

如需从仓库检出运行：

```sh
git clone https://github.com/emiliano-go/dsh-rebar.git
cd dsh-rebar
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 准备仓库产物。`pnpm dsh web` 使用这些已构建产物而不重新构建。

## 社区与支持

- 通过 [GitHub Discussions](https://github.com/emiliano-go/dsh-rebar/discussions) 提交反馈或 bug 报告。
- 为你的插件仓库添加 [`dsh-plugin`](https://github.com/topics/dsh-plugin) 话题以便被发现。
- 加入 <a href="https://discord.gg/4MrtZUhpxg">Rebar Discord 社区</a>。

## 参与贡献

参见 [CONTRIBUTING.zh.md](CONTRIBUTING.zh.md)。

## 开发

从[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)开始。

`pnpm run dev:web` 在一个终端中构建、提供服务并在源码修改时重建 client bundle；`make help` 列出 Web 与 Desktop 对应的 Make 目标；完整表格见该指南的应用命令一节。

面向 agent，请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
