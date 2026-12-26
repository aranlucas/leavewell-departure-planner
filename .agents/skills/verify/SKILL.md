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
  mkdir -p "$EVIDENCE" && EVIDENCE=$(cd "$EVIDENCE" && pwd -P) || return 1
  EKEY=$(stat -f %d:%i "$EVIDENCE") || return 1
  RUN=$(mktemp -d) && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) || { RUN=; return 1; }
  printf '%s\n' "$RUN $EVIDENCE $EKEY" > "$RUN/.verify-run" || return 1
  KEY=$(stat -f %d:%i "$RUN/.verify-run") || return 1
  printf 'RUN=%q EVIDENCE=%q KEY=%q EKEY=%q\n' "$RUN" "$EVIDENCE" "$KEY" "$EKEY"
  export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0
  mkdir "$RUN/app" "$RUN/home" || return 1
  STORE=$(pnpm store path) || return 1
  HUSKY=0 HOME=$RUN/home pnpm install --frozen-lockfile --store-dir "$STORE" < /dev/null &&
    HOME=$RUN/home pnpm run build && HOME=$RUN/home npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27 || return 1
  ln -s "$PWD"/{node_modules,package.json,dist,server.mjs} "$RUN/app/" || return 1
  PORTLESS_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  [ -n "$PORTLESS_PORT" ] && export PORTLESS_PORT || return 1
  app > "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  echo "$APP" > "$RUN/pids" || return 1
  URL=$(portless get $NAME --no-worktree)
  curl -sf --retry 40 --retry-delay 1 --retry-all-errors "$URL/healthz"; local ok=$?
  [ -s "$RUN/portless/proxy.pid" ] || { echo "the proxy port was taken"; ok=1; }
  local tree
  tree=$(ps -ax -o pid=,ppid=) || return 1
  printf '%s\n' "$tree" | awk -v app="$APP" '
    { parent[$1]=$2 }
    END { for (p in parent) { q=p; while (q>1 && q!=app) q=parent[q]; if (q==app) print p } }
  ' > "$RUN/family" && grep -qx "$APP" "$RUN/family" && mv "$RUN/family" "$RUN/pids" || return 1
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

After an interruption, paste the printed assignments in the repository root. Cleanup checks saved PIDs and their descendants against the app folder and log handles. If another process uses that folder, close it before retrying.

```sh
left() {
  local dirs tree probe saved p rows
  saved=$(for p in "$RUN/pids" "$RUN/portless/proxy.pid"; do
    if [ -f "$p" ]; then cat "$p" || exit 1; echo; fi
  done) || return 1
  dirs=$(lsof -a -u "$(id -u)" -d cwd,1 -Fpfn) && tree=$(ps -ax -o pid=,ppid=) || return 1
  rows=$(printf '%s\n' "$saved" "$tree" "$dirs" | awk -v me="$$" -v run="$RUN" -v ev="$EVIDENCE" '
    /^[0-9]+$/ { ours[$1]=1 }
    NF==2 && $1~/^[0-9]+$/ { parent[$1]=$2; if ($2==me) child=1 }
    /^p/ { p=substr($0,2) }
    /^f/ { fd=substr($0,2) }
    /^n/ && fd=="cwd" { cwd[p]=substr($0,2) }
    /^n/ && fd=="1" && ($0=="n" ev "/app.log" || $0=="n" run "/portless/proxy.log") { logfd[p]=1 }
    END {
      if (!(me in parent && child && cwd[me] ~ /^\//)) exit 1
      for (p in cwd) if (cwd[p]==run "/app") {
        q=p; while (q>1 && !ours[q]) q=parent[q]
        if (!(p in parent && ours[q] && (logfd[p] || logfd[parent[p]]))) exit 1
        print p, (logfd[p] ? "stop" : "wait")
      }
    }') || return 1
  probe=$(cd "$RUN/app" && lsof -a -d cwd -t .) || return 1
  [ -n "$probe" ] || return 1
  while read -r p; do
    case "$p" in "") continue;; 0*|*[^0-9]*) return 1;; esac
    if kill -0 "$p" 2>/dev/null; then printf '%s\n' "$rows" | grep -q "^$p " || return 1; fi
  done <<< "$probe"$'\n'"$saved"
  printf '%s' "$rows"
}
clean_up() {
  local marker="$RUN/.verify-run" rows i p action
  [ -n "$RUN" ] && [ -f "$marker" ] && [ ! -L "$marker" ] && [ -n "$KEY" ] && [ "$(stat -f %d:%i "$marker")" = "$KEY" ] &&
    [ "$(cat "$marker")" = "$RUN $EVIDENCE${EKEY:+ $EKEY}" ] && [ "$(cd "$RUN" && pwd -P)" = "$RUN" ] &&
    [ -n "$EVIDENCE" ] && [ "$(cd "$EVIDENCE" && pwd -P)" = "$EVIDENCE" ] &&
    { [ -z "$EKEY" ] || [ "$(stat -f %d:%i "$EVIDENCE")" = "$EKEY" ]; } &&
    rows=$(left) || { echo "STOP: cannot verify run or processes"; return 1; }
  if [ -x "$RUN/cli/node_modules/.bin/playwright-cli" ]; then
    (cd "$EVIDENCE" && HOME=$RUN/home "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" close) || return 1
  fi
  for i in {1..20}; do
    rows=$(left) || return 1
    [ -n "$rows" ] || break
    while read -r p action; do
      if [ "$action" = stop ]; then kill -TERM "$p" 2>/dev/null; fi
    done <<< "$rows"
    sleep 0.5
  done
  [ -z "$rows" ] && rm -rf "${RUN:?}" && CHECKED= && echo "all stopped" || return 1
  ls "$EVIDENCE" && echo "evidence: $EVIDENCE" && git status --short
}
clean_up
```

Expect `all stopped`. Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the `look` line that proves it, console errors and the evidence path. Say what was not covered: the deployed site, real phones, other browsers, and an upgrade between two service worker releases.
