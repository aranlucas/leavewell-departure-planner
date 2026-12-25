# Feature map

| File | Covers |
| --- | --- |
| [departure.md](departure.md) | The recommended departure, routes, steps, buffers and the what-if slider |
| [clock-times.md](clock-times.md) | Daylight saving, earliest departure, finish-by cutoffs, overnight trips |
| [scenarios.md](scenarios.md) | Save, reopen, reuse, export and import |
| [offline-and-storage.md](offline-and-storage.md) | Offline use, damaged or full storage, the web server |

## Baseline preconditions

- Launch, Doctor and Helpers in [SKILL.md](../SKILL.md) have passed in this shell.
- Each file starts with `fresh`, so the files run in any order.

## Proof rules

- The model uses a fixed seed and the demo is synthetic, so the times below repeat exactly. If a change is meant to move them, work out the new time by hand first.
- An error must be shown and the previous work must still be there. Check both.
- Read stored data with `pw localstorage-get leavewell.v1`, and exported files with `jq`. A message that says "saved" is not proof.
- Screenshots count only after you have opened them.
