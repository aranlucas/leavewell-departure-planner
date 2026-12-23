import { Temporal } from "@js-temporal/polyfill";
import { departureEntries } from "./prepare";
import { uid } from "./model";
import type { Scenario } from "./model";
import { parseTime } from "./time";
import { validateScenario } from "./validation";

export function reuseScenario(source: Scenario, date: string, timeZone: string): Scenario {
  // Resolve offset-bearing entries in the original zone before moving civil dates.
  function local(value: string) {
    return Temporal.Instant.fromEpochMilliseconds(
      parseTime(value, source.timeZone, source.disambiguation),
    )
      .toZonedDateTimeISO(source.timeZone)
      .toPlainDateTime();
  }

  const days = local(source.arrivalLocal).toPlainDate().until(Temporal.PlainDate.from(date));

  function shift(value: string) {
    const moved = local(value).add(days);

    return moved.toString({ smallestUnit: moved.second ? "second" : "minute" });
  }

  const copy = structuredClone(source);
  copy.id = uid();
  copy.timeZone = timeZone;
  copy.disambiguation = "reject";
  copy.arrivalLocal = shift(source.arrivalLocal);

  if (source.earliestLocal) {
    copy.earliestLocal = shift(source.earliestLocal);
  }

  for (const plan of copy.plans) {
    for (const step of plan.steps) {
      if (step.finishByLocal) {
        step.finishByLocal = shift(step.finishByLocal);
      }

      if (step.kind === "transit") {
        step.departures = departureEntries(step.departures).map(shift).join("\n");
        step.departuresUnconfirmed = true;
      } else {
        step.departures = "";
      }
    }
  }

  validateScenario(copy);

  return copy;
}
