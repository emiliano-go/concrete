# DeepSeek Harness

English | [中文](README.zh.md)

## This fork

This is [emiliano-go/dsh-rebar](https://github.com/emiliano-go/dsh-rebar), a fork of DeepSeek Harness that carries one addition: the `rebar` client plugin in `packages/client/ui-rebar`. It turns the harness into the front end of a personal model whose rules do the routing, and whose 3.1 million parameter network only repairs what those rules refuse.

What the plugin adds, in the composer and in the session:

- a **workspace write** chip and a **web on miss** chip, so the two decisions that most change a turn's risk are one click rather than a paragraph of instructions;
- a **records drawer** that shows what the model actually stored, per tool, so a wrong write is visible instead of inferred;
- a **tool palette** with the model's whole toolset one click from the composer;
- a **gate chip** for the confirm step, keyed on the answer the person gave;
- a `rebar-trace` fenced block that renders the model's repair trace, so a repaired request shows its four gates rather than a black box.

The network and the tool package live in separate repositories:

- [emiliano-go/rebar](https://github.com/emiliano-go/rebar): the network, the grammars, the intent decoder, the benchmarks;
- [emiliano-go/rebar-mcp](https://github.com/emiliano-go/rebar-mcp): the rules layer and the fifteen record tools, with no weights in sight.

### The math model

[emiliano-go/rebar-math](https://github.com/emiliano-go/rebar-math) is the same network pointed at Lean: it writes a proof, Lean judges it, and the diagnostics go back into the next round. The bundle carries one row for it, `mcp-server-rebar-math`, so a session sees five tools:

| Tool | What it is |
|---|---|
| `math_ask` | read a question in words as the statement it is about, then check it |
| `math_status` | what is installed, with the path of each piece |
| `math_check` | compile Lean source through the oracle |
| `math_ladder` | the tactic ladder: search, and no model |
| `math_prove` | the repair loop, with Lean as the judge |

`math_ask` takes the words a person typed. It reads the sentence as a Lean
statement, quotes the reading it chose, and checks that, so an informal
question is answered and a wrong reading shows up as a statement to argue
with.

```sh
scripts/rebar-math-setup.sh          # clone it, then report what is missing
scripts/rebar-math-setup.sh --venv   # also build its interpreter with torch
scripts/rebar-math-setup.sh --lean   # also install Lean through elan
```

The weights are committed in that repository, so the only downloads are Lean and, for the calculus tier, Mathlib. It runs on CPU. A machine without the checkout fails that row alone.

Both surfaces typeset: a trace keeps the thinking it summarizes above the flowchart, and the math tools render their statements, results and formulas as Markdown rather than as TeX source.

Everything below is upstream DeepSeek Harness documentation and applies unchanged.

## Upstream

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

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
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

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
