import { Temporal } from "@js-temporal/polyfill";
import type { Disambiguation } from "./model";

export const MINUTE = 60_000;

// Enough for every departure of a full-size scenario (5 plans × 20 steps × 200 entries).
const PARSED_TIMES_LIMIT = 20_000;

const parsedTimes = new Map<string, number>();

/**
 * Civil time is resolved once; all travel durations are elapsed milliseconds.
 * Every edit re-reads whole timetables, so successful results are remembered.
 */
export function parseTime(
  value: string,
  zone: string,
  disambiguation: Disambiguation = "reject",
): number {
  const key = `${disambiguation}|${zone}|${value}`;
  const known = parsedTimes.get(key);

  if (known !== undefined) {
    return known;
  }

  const epoch = resolveTime(value, zone, disambiguation);

  if (parsedTimes.size >= PARSED_TIMES_LIMIT) {
    parsedTimes.clear();
  }

  parsedTimes.set(key, epoch);

  return epoch;
}

function resolveTime(value: string, zone: string, disambiguation: Disambiguation): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)) {
    throw new Error("Use a full date and time, such as 2026-10-03T06:12.");
  }

  try {
    Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(zone);
    // Temporal also reads a zone out of a full timestamp, which labels cannot be formatted with.
    formatsFor(zone);
  } catch {
    throw new Error(`“${zone}” is not a valid IANA time zone.`);
  }

  if (/(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    try {
      return Temporal.Instant.from(value).epochMilliseconds;
    } catch {
      throw new Error(`Invalid date or time: ${value}.`);
    }
  }

  let civil: Temporal.PlainDateTime;

  try {
    civil = Temporal.PlainDateTime.from(value, { overflow: "reject" });
  } catch {
    throw new Error(`Invalid date or time: ${value}.`);
  }

  const first = civil.toZonedDateTime(zone, { disambiguation: "earlier" });
  const second = civil.toZonedDateTime(zone, { disambiguation: "later" });

  if (!first.toPlainDateTime().equals(civil) || !second.toPlainDateTime().equals(civil)) {
    throw new Error(
      `${value} does not exist in ${zone} because the clock jumps forward. Choose an existing time.`,
    );
  }

  if (first.epochMilliseconds !== second.epochMilliseconds && disambiguation === "reject") {
    throw new Error(
      `${value} occurs twice in ${zone}. Choose the first or second occurrence under Time settings, or add an explicit UTC offset to schedule entries.`,
    );
  }

  return (disambiguation === "later" ? second : first).epochMilliseconds;
}

type LabelFormats = { zone: string; time: Intl.DateTimeFormat; dateTime: Intl.DateTimeFormat };

let labelFormats: LabelFormats | undefined;

function formatsFor(zone: string): LabelFormats {
  if (labelFormats?.zone !== zone) {
    const options = { timeZone: zone, hour: "numeric", minute: "2-digit" } as const;
    labelFormats = {
      zone,
      time: Intl.DateTimeFormat("en-US", options),
      dateTime: Intl.DateTimeFormat("en-US", {
        ...options,
        month: "short",
        day: "numeric",
        timeZoneName: "short",
      }),
    };
  }

  return labelFormats;
}

export function timeLabel(epoch: number | null, zone: string, date = false): string {
  if (epoch === null || !Number.isFinite(epoch)) {
    return "—";
  }

  const formats = formatsFor(zone);

  return (date ? formats.dateTime : formats.time).format(epoch);
}

/** Show the local date away from the departure day and the offset during a repeated hour. */
export function timelineTimeLabel(
  epoch: number | null,
  zone: string,
  departureDate: string | null,
): string {
  const label = timeLabel(epoch, zone);

  if (epoch === null || !Number.isFinite(epoch)) {
    return label;
  }

  const instant = Temporal.Instant.fromEpochMilliseconds(Math.floor(epoch)).toZonedDateTimeISO(
    zone,
  );

  const civil = instant.toPlainDateTime();
  const earlier = civil.toZonedDateTime(zone, { disambiguation: "earlier" });
  const later = civil.toZonedDateTime(zone, { disambiguation: "later" });

  const date = civil.toPlainDate().toString();
  const clock = earlier.equals(later) ? label : `${label} UTC${instant.offset}`;

  return date === departureDate ? clock : `${clock} (${date})`;
}

export function offsetLabel(epoch: number, zone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(Math.floor(epoch)).toZonedDateTimeISO(zone).offset;
}

export function localDate(epoch: number, zone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(Math.floor(epoch))
    .toZonedDateTimeISO(zone)
    .toPlainDate()
    .toString();
}
