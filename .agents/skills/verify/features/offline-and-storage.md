# Offline and storage

After one visit the planner works with no network. Everything the traveler enters stays on the device, and damaged data is never overwritten without asking.

## Sub-features

- Offline reload, calculation and saving
- Damaged and full storage
- The Node server: app routes, missing files, bad paths and headers

## How to get to it (user POV)

The footer says **Available offline** when the cache is ready. Storage problems appear as a banner with **Retry device saving**.

## Driving it with playwright-cli

Preconditions: Launch, Doctor and Helpers have passed.

1. Go offline after one online reload. Expect `5:57 AM`, then `Offline trip` after another offline reload, and `offline` as the third line.

   ```sh
   fresh
   quiet run-code "async page => { await page.getByText('Available offline').waitFor({ timeout: 10000 }) }"; quiet reload
   quiet network-state-set offline; quiet reload; look
   fill 'Scenario name' 'Offline trip'; quiet reload; look
   pw --raw eval "() => navigator.onLine ? 'online' : 'offline'"
   quiet network-state-set online
   ```

2. Damage the stored data. Expect a message that it could not be read, and `{bad` still stored after an edit. After **Retry device saving**, expect the edit in storage.

   ```sh
   quiet localstorage-set leavewell.v1 '{bad'; quiet reload; look
   fill 'Scenario name' 'After damage'; pw --raw localstorage-get leavewell.v1
   tap "'Retry device saving'"; look
   pw --raw localstorage-get leavewell.v1 | sed 's/^leavewell.v1=//' | jq -r .draft.name
   ```

3. Fill the storage. Expect a `full` message, with `Kept in memory` still on screen.

   ```sh
   fresh
   quiet eval "() => { Storage.prototype.setItem = () => { throw new Error('full') } }"
   fill 'Scenario name' 'Kept in memory'; look; quiet reload
   ```

4. Ask the server for good and bad paths. Expect `200`, `404`, `403`, `400`, `405`, then a `content-security-policy` line.

   ```sh
   for p in /any/route /missing.js /..%2fpackage.json /%zz; do curl -s -o /dev/null -w "%{http_code} $p\n" --path-as-is "$URL$p"; done
   curl -s -o /dev/null -w '%{http_code} POST\n' -X POST "$URL/"
   curl -sI "$URL/" | grep -i '^content-security-policy'
   ```

5. Read the console. Expect no errors.

   ```sh
   pw console error
   ```

## Gotchas

- The first visit fills the cache. The page can only reload offline after the footer says so.
- `curl` normalizes paths unless it gets `--path-as-is`.
- The service worker serves the cached build. After a rebuild, reload twice before you judge a change.
