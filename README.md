# Concrete

*Concrete — reinforced by Rebar.*

English | [中文](README.zh.md)

## Introduction

Concrete is the local AI workspace & personal BI harness reinforced by the **Rebar** model — a personal model whose rules do the routing, and whose 3.1 million parameter network only repairs what those rules refuse. Concrete is built on the DSH and Cordis lineage, as a fork of DeepSeek Harness on the Cordis plugin architecture.

This checkout is [emiliano-go/concrete](https://github.com/emiliano-go/concrete) and carries one addition beyond that lineage: the `rebar` client plugin in `packages/client/ui-rebar`. It turns the harness into the front end of the model described above.

What the plugin adds, in the composer and in the session:

- a **workspace write** chip and a **web on miss** chip, so the two decisions that most change a turn's risk are one click rather than a paragraph of instructions;
- a **records drawer** that shows what the model actually stored, per tool, so a wrong write is visible instead of inferred;
- a **tool palette** with the model's whole toolset one click from the composer;
- a **gate chip** for the confirm step, keyed on the answer the person gave;
- a `rebar-trace` fenced block that renders the model's repair trace, so a repaired request shows its four gates rather than a black box.

The network and the tool package live in separate repositories:

- [emiliano-go/rebar](https://github.com/emiliano-go/rebar): the network, the grammars, the intent decoder, the benchmarks;
- [emiliano-go/rebar-mcp](https://github.com/emiliano-go/rebar-mcp): the thirty-three record tools and their MCP server, with no weights in sight.

### The math model

[emiliano-go/rebar-math](https://github.com/emiliano-go/rebar-math) is the same network pointed at Lean: it writes a proof, Lean judges it, and the diagnostics go back into the next round. The bundle carries one row for it, `mcp-server-rebar-math`, so a session sees five tools:

| Tool | What it is |
|---|---|
| `math_ask` | read a question in words as the statement it is about, then check it |
| `math_status` | what is installed, with the path of each piece |
| `math_check` | compile Lean source through the oracle |
| `math_ladder` | the tactic ladder: search, and no model |
| `math_prove` | the repair loop, with Lean as the judge |

`math_ask` takes the words a person typed. It reads the sentence as a Lean statement, quotes the reading it chose, and checks that, so an informal question is answered and a wrong reading shows up as a statement to argue with.

```sh
scripts/rebar-math-setup.sh          # clone it, then report what is missing
scripts/rebar-math-setup.sh --venv   # also build its interpreter with torch
scripts/rebar-math-setup.sh --lean   # also install Lean through elan
```

The weights are committed in that repository, so the only downloads are Lean and, for the calculus tier, Mathlib. It runs on CPU. A machine without the checkout fails that row alone.

Both surfaces typeset: a trace keeps the thinking it summarizes above the flowchart, and the math tools render their statements, results and formulas as Markdown rather than as TeX source.

### The code model

[emiliano-go/rebar-code](https://github.com/emiliano-go/rebar-code) is the same network pointed at source files: it reads a codebase and writes code against it. The bundle carries one row for it, `mcp-server-rebar-code`, so a session sees eight tools:

| Tool | What it is |
|---|---|
| `code_status` | what is installed, with the path of each piece |
| `code_review` | a reading of the code, and what is wrong with it |
| `code_outline` | the shape of a file: its symbols, in order, without the bodies |
| `code_explain` | what a piece of code does, in words |
| `code_scaffold` | a new file's skeleton, from a path and a name |
| `code_generate` | write code from an instruction, against the files it is given |
| `code_run` | run a snippet, test or build in a bounded sandbox |
| `code_search` | text or regex matches across a file or a tree |

`code_review` is the one to reach for on a file you did not write: it reports what is wrong in the order that matters, and it changes nothing. `code_generate` is the general call behind it, and the other six are the ways to ask a narrower question first.

```sh
scripts/rebar-code-setup.sh          # clone it, then report what is missing
scripts/rebar-code-setup.sh --venv   # also build its interpreter with torch
scripts/rebar-code-setup.sh --update # fast-forward an existing checkout
```

The network is the pinned `rebar` submodule, which the setup script fetches along with the checkout. A machine without the checkout fails that row alone.

The code tools typeset too: a result is Markdown, and the facts beside it are the verdict, the files a call touched, the findings a review reported, and the symbols an outline listed.

The sections below describe running and developing Rebar.

## Overview

Rebar (`dsh`) is an open-source agent harness with an **everything-is-a-plugin** architecture powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

## Developer preview

Rebar is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

Install `Node.js`, then run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run from a repository checkout:

```sh
git clone https://github.com/emiliano-go/dsh-rebar.git
cd dsh-rebar
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/emiliano-go/dsh-rebar/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">Rebar Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
