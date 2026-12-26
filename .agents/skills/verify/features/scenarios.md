# Scenarios

A traveler can keep up to 20 named scenarios on the device, reuse one for another day, and move them between devices as files.

## Sub-features

- Save, reopen and delete across tabs
- Reuse a journey on a new date, with timetables to confirm
- Export and import

## How to get to it (user POV)

**Save scenario** is beside the name. **Scenarios** in the header opens the library with demos, saved scenarios and **Import scenario file**. **Export scenario** downloads the draft.

## Driving it with playwright-cli

Preconditions: Launch, Doctor and Helpers have passed. `stored` prints the draft and the saved names from storage.

```sh
stored() { pw --raw localstorage-get leavewell.v1 | sed 's/^leavewell.v1=//' | jq -c '[.draft.name, [.saved[].name]]'; }
load() { quiet run-code "async page => { await page.getByLabel('Import scenario file', { exact: true }).setInputFiles('$1'); await page.getByText('$2').first().waitFor({ timeout: 10000 }) }"; look; }
```

1. Save a trip, reload, then open it from the library after loading a demo. Expect `["First trip",["First trip"]]`, then the demo `Across town, on time`, then `First trip`.

   ```sh
   fresh
   fill 'Scenario name' 'First trip'; tap "'Save scenario'"; quiet reload; stored
   tap "'Scenarios', exact: true"; tap "/^Across town/"; look
   tap "'Scenarios', exact: true"; pw screenshot --filename=library.png
   tap "/^First trip/"; look
   ```

2. Reuse it a week later. Expect the train step to ask: `confirm or replace the copied departures`. After confirming, expect `5:57 AM`, a deadline of `2026-10-10T08:30`, and the saved original unchanged at `2026-10-03T08:30`.

   ```sh
   tap "'Scenarios', exact: true"; tap "'Reuse', exact: true"
   fill 'New arrival date' 2026-10-10; tap "'Create copy'"; look
   tap "/^Train to the airport/"; tap "'Confirm departures', exact: true"; look
   pw --raw localstorage-get leavewell.v1 | sed 's/^leavewell.v1=//' | jq -c '[.draft.arrivalLocal, .saved[0].arrivalLocal]'
   ```

3. Export, then import the file with a new name. Expect `Round trip`.

   ```sh
   quiet run-code "async page => { const d = page.waitForEvent('download'); await page.getByRole('button', { name: /^Export/ }).click(); await (await d).saveAs('$EVIDENCE/export.json') }"
   jq '.scenario.name = "Round trip"' "$EVIDENCE/export.json" > "$EVIDENCE/good.json"; load "$EVIDENCE/good.json" 'Scenario imported'
   ```

4. Import bad files. Expect `not valid JSON`, `Unsupported file format`, then `fastest ≤ typical ≤ slowest`. The name stays `Round trip` each time.

   ```sh
   echo '{bad' > "$EVIDENCE/bad.json"; load "$EVIDENCE/bad.json" 'not valid JSON'
   jq '.version = 99' "$EVIDENCE/good.json" > "$EVIDENCE/future.json"; load "$EVIDENCE/future.json" 'Unsupported file format'
   jq '.scenario.plans[0].steps[0].min = 900' "$EVIDENCE/good.json" > "$EVIDENCE/order.json"; load "$EVIDENCE/order.json" 'use fastest'
   ```

5. Open the same workspace in a second tab. Delete the saved copy in the first tab. Expect the draft to stay, with `["Round trip",[]]`.

   ```sh
   quiet tab-new "$URL/"; look
   quiet tab-select 0
   tap "'Scenarios', exact: true"; tap "'Delete saved First trip'"; stored
   ```

6. Edit the older tab. Expect `Local edit` and a warning about another tab. Storage must still show `["Round trip",[]]`. Export the edit before closing the tab. The file must contain `Local edit`.

   ```sh
   quiet tab-select 1
   fill 'Scenario name' 'Local edit'; look; stored
   quiet run-code "async page => { const d = page.waitForEvent('download'); await page.getByRole('button', { name: /^Export/ }).click(); await (await d).saveAs('$EVIDENCE/local.json') }"
   jq -r .scenario.name "$EVIDENCE/local.json"
   quiet tab-close 1
   ```

## Gotchas

- Opening a saved scenario edits the draft. The saved copy changes only with **Save scenario**.
- Messages close after eight seconds. `look` right after the action.
- A scenario with an input error cannot be saved or exported, but the draft stays on screen.
