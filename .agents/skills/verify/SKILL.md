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
EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}; RUN=$(mktemp -d); NAME=verify.leavewell; STORE=$(pnpm store path); APP=; CHECKED=
export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0
portless() { HOME=$RUN/home node_modules/.bin/portless "$@"; }
app() { export HOME=$RUN/home; exec node_modules/.bin/portless run --no-worktree --name $NAME node server.mjs; }
family() { local p; for p in "$@"; do echo "$p"; family $(pgrep -P "$p"); done; }
alive() { ps -o pid=,lstart= -p "$(paste -sd, - < "$1")"; }
launch() {
  mkdir -p "$EVIDENCE" "$RUN/home" && HUSKY=0 HOME=$RUN/home pnpm install --frozen-lockfile --store-dir "$STORE" < /dev/null &&
    HOME=$RUN/home pnpm run build && HOME=$RUN/home npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27 || return 1
  export PORTLESS_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  app > "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  URL=$(portless get $NAME --no-worktree)
  curl -sf --retry 40 --retry-delay 1 --retry-all-errors "$URL/healthz"; local ok=$?
  [ -s "$RUN/portless/proxy.pid" ] || { echo "the proxy port was taken"; ok=1; }
  family $APP $(cat "$RUN/portless/proxy.pid") > "$RUN/pids"; alive "$RUN/pids" > "$RUN/started"
  return $ok
}
launch; echo " launch $?"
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

Works after a crash too: it stops only processes that this launch recorded.

```sh
cli close
[ -n "$APP" ] && { kill $APP; wait $APP; } 2> /dev/null
[ -s "$RUN/portless/proxy.pid" ] && portless proxy stop   # without that file it would stop any proxy on the port
left() { [ -f "$RUN/started" ] && alive "$RUN/pids" | grep -Fxf "$RUN/started" | awk '{ print $1 }'; }
for p in $(left); do kill "$p"; done
for i in $(seq 20); do [ -z "$(left)" ] && break; sleep 0.5; done
[ -z "$(left)" ] && [ -z "$(pgrep -f "$RUN")" ] && rm -rf "${RUN:?}" && echo "all stopped"
ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git status --short
```

Expect `all stopped`, after `Proxy stopped.` if the app had started. Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the `look` line that proves it, console errors and the evidence path. Say what was not covered: the deployed site, real phones, other browsers, and an upgrade between two service worker releases.
