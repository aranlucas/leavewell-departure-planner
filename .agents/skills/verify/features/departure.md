# Departure

The traveler enters a deadline and a chain of steps. Leavewell works backward and shows the latest time to leave that still works in the chosen share of model runs.

## Sub-features

- Arrival buffer and coverage target
- Alternative routes, and steps that can be edited, added, moved and removed
- Timetable steps: only listed departures exist
- What-if slider, timeline and risk per connection

## How to get to it (user POV)

Open the page. The airport demo is loaded, with its result in the dark card. Select a route, then a step, to edit it.

## Driving it with playwright-cli

Preconditions: Launch, Doctor and Helpers have passed.

1. Ask for a longer buffer, then for full coverage. Expect `5:57 AM`, then `5:42 AM`, then `5:21 AM`. Each step must be earlier than the one before.

   ```sh
   fresh
   number 'Arrival buffer' 25; look
   quiet fill "getByRole('slider', { name: /Model coverage target/ })" 100; look
   ```

2. Check the arithmetic by hand. With every duration fixed at its typical value, rail must give `6:27 AM` and driving `6:35 AM`.

   Rail: 8:30 − 10 buffer − 12 − 20 − (10 + 3) − 9 = 7:26 at the terminal. The train takes 38, so the last one is 6:42. Board 2 before, walk 12 + 1. Driving: 7:35 at check-in − 15 − (40 + 5).

   ```sh
   fresh
   pw --raw localstorage-get leavewell.v1 | sed 's/^leavewell.v1=//' | jq '{format: "leavewell", version: 2, scenario: (.draft | .name = "Fixed" | .plans[].steps[] |= (.min = .mode | .max = .mode))}' > "$EVIDENCE/fixed.json"
   quiet run-code "async page => { await page.getByLabel('Import scenario file', { exact: true }).setInputFiles('$EVIDENCE/fixed.json'); await page.getByText('Scenario imported').waitFor({ timeout: 10000 }) }"; look
   tap "/Drive \\+ park/"; look
   ```

3. Leave later than recommended. Expect `91% on time` and an arrival of `7:44 AM`, then `13% on time` and `8:14 AM`.

   ```sh
   fresh
   risk() { pw --raw eval "() => [document.querySelector('.what-if-result').innerText, document.querySelector('.arrival-line').innerText].join(' | ').replace(/\\s+/g, ' ')"; }
   risk; quiet fill "getByRole('slider', { name: /departure offset/ })" 30; risk
   pw screenshot --full-page --filename=what-if.png
   ```

4. Break a step, then repair it. Expect `use fastest ≤ typical ≤ slowest`, then `5:57 AM` with no message.

   ```sh
   fresh
   tap "/^Train to the airport/"
   number Fastest 90; look; number Fastest 36; look
   ```

5. Take away the trains. Expect `cannot meet 90% model coverage` and no time.

   ```sh
   fill 'Scheduled departures' 2026-10-03T09:00; look
   ```

6. Add an alternative, then remove it. Expect `3`, then `2`.

   ```sh
   fresh
   routes() { pw --raw eval "() => document.querySelectorAll('.plan-option').length"; }
   tap "'Add alternative'"; routes; tap "'Remove selected plan'"; routes
   ```

## Gotchas

- The recommendation jumps from train to train. A small change to a duration may not move it.
- "All slowest bounds" shows a dash when no listed train fits the slowest durations. That is correct.
- `100%` coverage means every sampled run, not a guarantee.
