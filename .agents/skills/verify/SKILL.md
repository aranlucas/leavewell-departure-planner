---
name: verify
description: Verify Leavewell by running the production build behind server.mjs and driving the departure planner in a headless browser, including offline use and scenario files. Use before shipping a change to src/, server.mjs or the service worker; skip for docs-only or test-only changes.
---

# Verify Leavewell

`pnpm run check:ci` covers the suites. This drives the built app the way a traveler does. No secrets, no backend.

Run everything from the repository root in one zsh or bash shell.

## Launch

The production build runs through portless with a private proxy and a scratch home folder. The dev server has no offline cache. Two runs can share a machine from two checkouts.

```sh
portless() { HOME=$RUN/home node_modules/.bin/portless "$@"; }
app() { export HOME=$RUN/home; cd "$RUN/app" && exec node_modules/.bin/portless run --no-worktree --name $NAME node server.mjs; }
launch() {
  RUN=; APP=; CHECKED=; NAME=verify.leavewell
  EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)} && [ -n "$EVIDENCE" ] || return 1
  RUN=$(mktemp -d) && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) || { RUN=; return 1; }
  printf '%s\n' "$RUN $EVIDENCE" > "$RUN/.verify-run" || return 1
  echo "RUN=$RUN EVIDENCE=$EVIDENCE"
  export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0
  STORE=$(pnpm store path) || return 1
  mkdir -p "$EVIDENCE" "$RUN/home" && HUSKY=0 HOME=$RUN/home pnpm install --frozen-lockfile --store-dir "$STORE" < /dev/null &&
    HOME=$RUN/home pnpm run build && HOME=$RUN/home npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27 || return 1
  mkdir "$RUN/app" && ln -s "$PWD"/{node_modules,package.json,dist,server.mjs} "$RUN/app/" || return 1
  PORTLESS_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  [ -n "$PORTLESS_PORT" ] && export PORTLESS_PORT || return 1
  app > "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  URL=$(portless get $NAME --no-worktree)
  curl -sf --retry 40 --retry-delay 1 --retry-all-errors "$URL/healthz"; local ok=$?
  [ -s "$RUN/portless/proxy.pid" ] || { echo "the proxy port was taken"; ok=1; }
  local dirs
  dirs=$(lsof -a -u "$(id -u)" -d cwd -Fpn) || return 1
  printf '%s\n' "$dirs" | awk -v dir="$RUN/app" '/^p/ {p=substr($0,2)} $0=="n" dir {print p}' > "$RUN/pids" || return 1
  grep -qx "$APP" "$RUN/pids" || return 1
  return $ok
}
launch && echo " launch 0" || { echo " launch failed"; false; }
```

`ok launch 0` means the app answers. If not, read `$EVIDENCE/app.log` and go to Clean up.

## Doctor

```sh
doctor() {
  CHECKED=
  local port=$(portless list --json | jq -r --arg route "$NAME.localhost $APP" '.routes[] | select("\(.hostname) \(.pid)" == $route).port')
  portless doctor > "$EVIDENCE/portless.txt" || { echo "FAILED: the proxy is not ours"; return 1; }
  [ -n "$port" ] || { echo "FAILED: the route is not ours"; return 1; }
  grep -qx "$(lsof -nP -t -iTCP@127.0.0.1:$port -sTCP:LISTEN)" "$RUN/pids" || { echo "FAILED: the server is not ours"; return 1; }
  [ -f dist/index.html ] && [ -z "$(find src public index.html package.json pnpm-lock.yaml server.mjs tsconfig*.json vite.config.ts -newer dist/index.html 2>&1)" ] || { echo "FAILED: the build is older than the source, or a source file is missing"; return 1; }
  curl -sf "$URL/" | cmp -s - dist/index.html || { echo "FAILED: the page is not this checkout's build"; return 1; }
  CHECKED=$PWD; echo "doctor passed"
}
doctor
```

Only `doctor passed` lets the helpers run. Run it again after any edit.

## Helpers

```sh
cli() { (cd "$EVIDENCE" && HOME=$RUN/home "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
ready() { [ -n "$CHECKED" ] || { echo "FAILED: run Doctor first" >&2; return 1; }; }
pw() { ready && cli "$@"; }
req() { ready && curl -s "$@"; }
quiet() { local out; out=$(pw --raw "$@") || { echo "FAILED: $*"; echo "$out"; return 1; }; }
tap() { quiet click "getByRole('button', { name: $1 })"; }
fill() { quiet fill "getByLabel('$1', { exact: true })" "$2"; }
number() { quiet fill "getByRole('spinbutton', { name: '$1', exact: true })" "$2"; }
look() { pw --raw eval "() => [document.querySelector('.title-input').value, document.querySelector('[data-testid=recommendation]').innerText, ...[...document.querySelectorAll('[role=alert],[role=status]')].map(e => e.innerText.replace(/\s+/g, ' '))].join(' | ')"; }
fresh() { quiet localstorage-clear; quiet reload; look; }
quiet open "$URL/"; look
```

`look` prints the scenario name, the recommended departure and every message. It must start with `Morning at the airport | 5:57 AM`. `fresh` goes back to that demo. Any `FAILED:` line is a finding.

## Drive

[features/README.md](features/README.md) lists each feature. Run the files your change touches, or all four for a change to shared code or the build.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository. Open every screenshot. Pair each action with its `look` line, and check stored data and exported files as well as the screen.

## Clean up

After an interruption, use the printed `RUN` and `EVIDENCE` in the repository root. Only this run starts processes in its private app folder.

```sh
left() {
  local ids dirs
  dirs=$(lsof -a -u "$(id -u)" -d cwd -Fpn) && ids=$(ps -ax -o pid=) || return 1
  printf '%s\n' "$ids" "$dirs" | awk -v me="$$" -v dir="$RUN/app" '
    /^ *[0-9]+$/ { live[$1]=1 }
    /^p/ { p=substr($0,2) }
    /^n/ { if (p==me) seen=1; if ($0=="n" dir && live[p] && p!=me) print p }
    END { if (!(seen && live[me])) exit 1 }'
}
clean_up() {
  local pids i
  [ -n "$RUN" ] && [ -f "$RUN/.verify-run" ] && [ "$(cat "$RUN/.verify-run")" = "$RUN $EVIDENCE" ] &&
    [ "$(cd "$RUN" && pwd -P)" = "$RUN" ] && pids=$(left) || { echo "STOP: cannot verify run or processes"; return 1; }
  if [ -x "$RUN/cli/node_modules/.bin/playwright-cli" ]; then
    (cd "$EVIDENCE" && HOME=$RUN/home "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" close) || return 1
  fi
  for i in {1..20}; do
    pids=$(left) || return 1
    [ -n "$pids" ] || break
    printf '%s\n' "$pids" | xargs kill -TERM 2>/dev/null
    sleep 0.5
  done
  [ -z "$pids" ] && rm -rf "${RUN:?}" && CHECKED= && echo "all stopped" || return 1
  ls "$EVIDENCE" && echo "evidence: $EVIDENCE" && git status --short
}
clean_up
```

Expect `all stopped`. Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the `look` line that proves it, console errors and the evidence path. Say what was not covered: the deployed site, real phones, other browsers, and an upgrade between two service worker releases.
