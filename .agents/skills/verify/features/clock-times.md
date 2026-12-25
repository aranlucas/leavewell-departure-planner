# Clock times

Deadlines and timetables are local times in one time zone. Leavewell must refuse a time that does not exist, ask about one that happens twice, and never shift a trip silently.

## Sub-features

- Daylight saving gaps and repeated hours
- Earliest allowed departure
- Finish-by cutoff on a step
- Trips that start the day before

## How to get to it (user POV)

Change **Hard arrival deadline** and **Time zone** at the top. The other settings are under **Time settings & assumptions**. A cutoff is inside each step.

## Driving it with playwright-cli

Preconditions: Launch, Doctor and Helpers have passed.

1. Choose a time the clock skips, then one it repeats. Expect `does not exist`, then `occurs twice`, then `12:01 AM` with no message once a choice is made.

   ```sh
   fresh
   tap "/Drive \\+ park/"; quiet click "getByText('Time settings & assumptions', { exact: true })"
   fill 'Earliest allowed departure' ''
   fill 'Hard arrival deadline' 2026-03-08T02:30; look
   fill 'Hard arrival deadline' 2026-11-01T01:30; look
   quiet select "getByLabel('Repeated clock times (DST)')" later; look
   ```

2. Pick the first of the two hours instead. Expect one hour earlier, on the day before: `11:01 PM` and `Oct 31`.

   ```sh
   quiet select "getByLabel('Repeated clock times (DST)')" earlier; look
   pw --raw eval "() => document.querySelector('.departure-card > p').innerText"
   ```

3. Set an earliest departure that is too late. Expect `Your earliest allowed departure is too late`.

   ```sh
   fresh
   quiet eval "() => { document.querySelector('.time-settings').open = true }"
   fill 'Earliest allowed departure' 2026-10-03T08:00; look
   ```

4. Give a step a cutoff. Expect `6:01 AM`, then `5:42 AM`, and a `Finish by 7:15 AM` note in the timeline.

   ```sh
   fresh
   tap "/Drive \\+ park/"; look
   tap "/^Bag drop & check-in/"; fill 'Finish this step by' 2026-10-03T07:15; look
   pw --raw eval "() => document.querySelector('.checkpoint-note').innerText"
   ```

5. Enter a time zone that does not exist. Expect `is not a valid IANA time zone`.

   ```sh
   fill 'Time zone' Mars/Base; look
   ```

## Gotchas

- Changing the time zone keeps the clock times. It does not convert them.
- Browsers show the date field in their own language. Fill it with `YYYY-MM-DDTHH:MM`.
- An incomplete draft is not saved: the last valid draft stays in storage. Use `fresh` before the next journey.
