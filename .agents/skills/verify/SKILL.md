---
name: verify
description: Verify Leavewell by running the production build behind server.mjs and driving the departure planner in a headless browser, including offline use and scenario files. Use before shipping a change to src/, server.mjs or the service worker; skip for docs-only or test-only changes.
---

# Verify Leavewell

`pnpm run check:ci` covers the suites. This drives the built app the way a traveler does. No secrets, no backend. Run everything from the repository root in one shell.

## Launch

Use the production build: the dev server has no offline cache.

```sh
OUT=$(mktemp -d)
pnpm install --frozen-lockfile && pnpm run build
PORT=4404 node server.mjs > $OUT/app.log 2>&1 & APP=$!
curl -s -w '\n' --retry 40 --retry-delay 1 --retry-connrefused http://127.0.0.1:4404/healthz
pw() { (cd "$OUT" && npx -y @playwright/cli@latest -s=leavewell "$@"); }
leave() { pw --raw eval "document.querySelector('[data-testid=recommendation]').innerText"; }
alerts() { pw --raw eval "[...document.querySelectorAll('[role=alert],[role=status]')].map(e => e.innerText)"; }
```

Ready when `/healthz` prints `ok`. If port 4404 is taken, change it everywhere; `$OUT/app.log` must say `Leavewell is ready.`

## Drive

1. The recommendation follows the inputs. Note the first time; a 25 minute arrival buffer must make it earlier.

   ```sh
   pw open http://127.0.0.1:4404/; leave
   pw fill "getByRole('spinbutton', { name: 'Arrival buffer', exact: true })" 25; leave
   pw screenshot --full-page --filename=planner.png
   ```

2. Times that do not exist or occur twice. Expect `does not exist`, then `occurs twice`, then no alert once a choice is made.

   ```sh
   pw click "getByRole('button', { name: /Drive \+ park/ })"
   pw click "getByText('Time settings & assumptions', { exact: true })"
   pw fill "getByLabel('Earliest allowed departure')" ""
   pw fill "getByLabel('Hard arrival deadline')" 2026-03-08T02:30; alerts
   pw fill "getByLabel('Hard arrival deadline')" 2026-11-01T01:30; alerts
   pw select "getByLabel('Repeated clock times (DST)')" later; alerts; leave
   ```

3. Scenario files round-trip, and bad ones change nothing. Expect `Round trip`, then `not valid JSON`, then a rejection of the unknown version, with the name still `Round trip`.

   ```sh
   load() { pw --raw run-code "async page => { await page.getByLabel('Import scenario file', { exact: true }).setInputFiles('$1'); await page.waitForTimeout(500); return page.getByLabel('Scenario name', { exact: true }).inputValue() }"; }
   pw --raw run-code "async page => { const d = page.waitForEvent('download'); await page.getByRole('button', { name: /Export/ }).click(); await (await d).saveAs('$OUT/export.json') }"
   jq '.scenario.name = "Round trip"' $OUT/export.json > $OUT/good.json; load $OUT/good.json
   echo '{bad' > $OUT/bad.json; load $OUT/bad.json; alerts
   jq '.version = 99' $OUT/good.json > $OUT/future.json; load $OUT/future.json; alerts
   ```

4. Offline. After one online reload the app must load, calculate and keep edits with no network. Expect `Offline trip` after the second reload.

   ```sh
   pw find "Available offline"; pw reload
   pw network-state-set offline; pw reload; leave
   pw fill "getByLabel('Scenario name', { exact: true })" "Offline trip"
   pw reload; pw --raw eval "document.querySelector('input').value"
   pw network-state-set online
   ```

5. Damaged storage is kept, not erased. Expect an alert saying so, and `{bad` still stored.

   ```sh
   pw localstorage-set leavewell.v1 '{bad'; pw reload; alerts; pw localstorage-get leavewell.v1
   pw console error
   ```

6. The server. Expect `200`, `404`, `403`, `400`, `405`.

   ```sh
   for p in /any/route /missing.js /..%2fpackage.json /%zz; do curl -s -o /dev/null -w "%{http_code} $p\n" --path-as-is "http://127.0.0.1:4404$p"; done
   curl -s -o /dev/null -w '%{http_code} POST\n' -X POST http://127.0.0.1:4404/
   ```

For a changed duration or transit rule, work out the expected departure by hand first, then compare it with `leave`. `pnpm run deploy` publishes to Cloudflare and needs the user's go-ahead; `pnpm run deploy:dry-run` does not upload. Service-worker upgrades between two releases are not covered here.

## Clean up

```sh
pw close; kill $APP
```

Screenshots and exported files stay in `$OUT`.

## Report

List the journeys driven, the values printed, and the screenshot paths. If the build or start failed, quote the error from the terminal or `$OUT/app.log`.
