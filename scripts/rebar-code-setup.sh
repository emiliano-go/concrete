#!/usr/bin/env bash
# The code model, installed where the bundle's server row expects it.
#
# The row in packages/bundle/web-app/cordis.patch.yml starts
# ~/.local/share/rebar-code/codegen/serve, so this clones that repository
# there, brings its pinned rebar submodule with it, and runs the checkout's
# own setup check. It stops at the first thing the machine is missing instead
# of leaving a checkout that looks installed and is not.
#
#   scripts/rebar-code-setup.sh             install, then report what is missing
#   scripts/rebar-code-setup.sh --venv      also build the checkout's .venv with torch
#   scripts/rebar-code-setup.sh --update    fast-forward an existing checkout
#
# There is no package to install: the checkout is the distribution, and the
# smoke check is what starts the server.
set -euo pipefail

REPO="${REBAR_CODE_REPO:-https://github.com/emiliano-go/rebar-code.git}"
DEST="${REBAR_CODE_HOME:-$HOME/.local/share/rebar-code}"

log() { printf 'rebar-code: %s\n' "$*"; }
die() { printf 'rebar-code: %s\n' "$*" >&2; exit 1; }

usage() {
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
}

update=0
venv=0
for arg in "$@"; do
  case "$arg" in
    -h|--help) usage; exit 0 ;;
    --update) update=1 ;;
    --venv) venv=1 ;;
    *) die "unknown argument: $arg (try --help)" ;;
  esac
done

command -v git >/dev/null 2>&1 || die "git is required"

if [[ -d "$DEST/.git" ]]; then
  if (( update )); then
    log "updating $DEST"
    git -C "$DEST" pull --ff-only
  else
    log "using the existing checkout at $DEST (--update fast-forwards it)"
  fi
else
  log "cloning $REPO into $DEST"
  mkdir -p "$(dirname "$DEST")"
  git clone --recurse-submodules "$REPO" "$DEST"
fi

# The network is a pinned submodule; without it the codegen seam refuses to
# import, which is the failure this line exists to prevent.
if [[ -f "$DEST/.gitmodules" ]]; then
  log "bringing the pinned rebar submodule"
  git -C "$DEST" submodule update --init --recursive
fi

command -v python3 >/dev/null 2>&1 || die "python3 is required"

# The venv is built first, so the check that follows runs under the
# interpreter that will actually serve the tools; a check under the machine's
# python3 would report torch missing on a machine where it is installed.
if (( venv )); then
  [[ -f "$DEST/codegen/setup.py" ]] \
    || die "this checkout has no codegen/setup.py, so --venv has nothing to build (--update first)"
  log "building the interpreter environment (first run downloads torch)"
  python3 "$DEST/codegen/setup.py" --venv
fi

python="$DEST/.venv/bin/python"
if [[ ! -x "$python" ]]; then
  python="$(command -v python3)"
  log "no .venv in the checkout, checking with $python (--venv builds one)"
else
  log "checking with $python"
fi

# The checkout's own check when it ships one; otherwise the handshake the
# bundle will make, which is the contract the tools are wired under.
if [[ -f "$DEST/codegen/setup.py" ]]; then
  "$python" "$DEST/codegen/setup.py" --smoke
elif [[ -x "$DEST/codegen/serve" ]]; then
  log "checking the server's handshake"
  "$python" - "$DEST/codegen/serve" <<'PY'
"""Initialize the served MCP server and require the six code tools."""
import json
import subprocess
import sys

TOOLS = ["code_status", "code_review", "code_outline", "code_explain", "code_scaffold", "code_generate"]
serve = sys.argv[1]
proc = subprocess.Popen([serve], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)


def send(message):
    proc.stdin.write(json.dumps(message) + "\n")
    proc.stdin.flush()


def answer(wanted):
    while True:
        line = proc.stdout.readline()
        if not line:
            raise SystemExit("rebar-code: the server exited before answering request %s" % wanted)
        message = json.loads(line)
        if message.get("id") == wanted:
            return message


try:
    send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {},
        "clientInfo": {"name": "rebar-code-setup", "version": "0"}}})
    answer(1)
    send({"jsonrpc": "2.0", "method": "notifications/initialized"})
    send({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
    reply = answer(2)
finally:
    proc.terminate()
    proc.wait(timeout=10)

names = [tool.get("name", "") for tool in reply.get("result", {}).get("tools", [])]
missing = [name for name in TOOLS if name not in names]
if missing:
    raise SystemExit("rebar-code: tools/list is missing " + ", ".join(missing))
print("rebar-code: the server answers with %d tools: %s" % (len(names), ", ".join(names)))
PY
else
  die "no codegen server in $DEST: expected codegen/serve (or codegen/setup.py); --update brings the branch that adds it"
fi

cat <<EOF

rebar-code is installed at $DEST.
Start the harness (pnpm dsh web) and the rebar-code tools are in the session:
code_status, code_review, code_outline, code_explain, code_scaffold, code_generate.
EOF
