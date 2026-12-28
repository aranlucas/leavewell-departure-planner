import { reuseScenario } from "@/reuse";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Timeline from "@/components/timeline";
import { assert, describe, expect, it } from "vitest";
import { airportDemo, appointmentDemo } from "@/demo";
import {
  analyze,
  analyzePlans,
  journeySummary,
  backward,
  coverageAt,
  departureQuantile,
  forward,
  prepare,
  random,
  triangular,
} from "@/engine";
import type { Scenario } from "@/model";
import { MINUTE, offsetLabel, parseTime, timeLabel } from "@/time";
import { exportScenario, parseScenarioFile, validateScenario } from "@/validation";

function fixed(minutes = 60): Scenario {
  const s = appointmentDemo();
  s.timeZone = "America/Los_Angeles";
  s.arrivalLocal = "2026-10-03T08:00";
  s.finalBuffer = 0;
  s.earliestLocal = "";
  s.plans = [s.plans[0]];
  s.plans[0].steps = [
    {
      ...s.plans[0].steps[0],
      min: minutes,
      mode: minutes,
      max: minutes,
      buffer: 0,
    },
  ];
  s.activePlanId = s.plans[0].id;

  return s;
}

function transitScenario(): Scenario {
  const s = fixed(10);
  s.arrivalLocal = "2026-10-03T10:00";
  s.plans[0].steps.push({
    id: "bus",
    label: "Bus",
    kind: "transit",
    min: 20,
    mode: 20,
    max: 20,
    buffer: 0,
    boardingBuffer: 2,
    departures: "2026-10-03T09:15\n2026-10-03T09:30\n2026-10-03T09:45",
  });

  return s;
}

function overnightTransfer() {
  const s = transitScenario();
  s.timeZone = "UTC";
  s.arrivalLocal = "2026-10-03T00:30";
  const { steps } = s.plans[0];
  steps[1].departures = "2026-10-02T23:45";
  steps.push({
    ...steps[1],
    id: "transfer",
    label: "Transfer",
    departures: "2026-10-03T00:04,2026-10-03T00:10",
    finishByLocal: s.arrivalLocal,
  });

  return analyze(s, s.plans[0], 1);
}

function renderTimeline(scenario: Scenario) {
  const analysis = analyze(scenario, scenario.plans[0], 1);

  return renderToStaticMarkup(
    createElement(Timeline, { analysis, scenario, leave: analysis.recommendation }),
  );
}

const epoch = (v: string) => parseTime(v, "America/Los_Angeles");

describe("time zones, DST and overnight trips", () => {
  it("updates both timeline label formats when the scenario time zone changes", () => {
    const instant = Date.parse("2026-10-03T01:30:00Z");
    expect(timeLabel(instant, "UTC", true)).toContain("Oct 3");
    expect(timeLabel(instant, "America/Los_Angeles")).toMatch(/^6:30\sPM$/);
    expect(timeLabel(instant, "America/Los_Angeles", true)).toContain("Oct 2");
  });
  it("resolves equivalent exact instants across zones", () =>
    expect(parseTime("2026-10-03T11:00", "America/New_York")).toBe(epoch("2026-10-03T08:00")));
  it("rejects nonexistent civil times even when an occurrence is chosen", () => {
    for (const choice of ["reject", "earlier", "later"] as const) {
      expect(() => parseTime("2026-03-08T02:30", "America/Los_Angeles", choice)).toThrow(
        /does not exist/,
      );
    }
  });
  it("distinguishes repeated times by exactly one elapsed hour", () => {
    const a = parseTime("2026-11-01T01:30", "America/Los_Angeles", "earlier");
    const b = parseTime("2026-11-01T01:30", "America/Los_Angeles", "later");
    expect(b - a).toBe(60 * MINUTE);
    expect(offsetLabel(a, "America/Los_Angeles")).toBe("-07:00");
    expect(offsetLabel(b, "America/Los_Angeles")).toBe("-08:00");
  });
  it("subtracts elapsed time across spring-forward correctly", () => {
    const s = fixed(60);
    s.arrivalLocal = "2026-03-08T03:30";
    expect(analyze(s, s.plans[0]).recommendation).toBe(epoch("2026-03-08T01:30"));
  });
  it("subtracts elapsed time across fall-back correctly", () => {
    const s = fixed(60);
    s.arrivalLocal = "2026-11-01T01:30";
    s.disambiguation = "later";
    expect(analyze(s, s.plans[0]).recommendation).toBe(
      parseTime(s.arrivalLocal, s.timeZone, "earlier"),
    );
  });
  it("distinguishes a one-hour step ending at the second 1:30 AM", () => {
    const s = fixed(60);
    s.arrivalLocal = "2026-11-01T01:30";
    s.disambiguation = "later";
    s.plans[0].steps[0].finishByLocal = s.arrivalLocal;
    const markup = renderTimeline(s);

    expect(markup).toMatch(/Leave at 1:30\sAM UTC-07:00/);
    expect(markup).toMatch(/Finish by 1:30\sAM UTC-08:00/);
    expect(markup).toMatch(/Typical completion: 1:30\sAM UTC-08:00/);
    expect(markup).toMatch(/1:30\sAM UTC-08:00 · arrive/);
  });
  it("dates the end of an overnight step and arrival in the trip's local year", () => {
    const s = fixed(60);
    s.arrivalLocal = "2027-01-01T00:30";
    const markup = renderTimeline(s);

    expect(markup).toMatch(/Leave at 11:30\sPM</);
    expect(markup).toMatch(/12:30\sAM \(2027-01-01\)<\/span>/);
    expect(markup).toMatch(/12:30\sAM \(2027-01-01\) · arrive/);
  });
  it("keeps ordinary boarding times short", () => {
    const s = transitScenario();
    const markup = renderTimeline(s);

    expect(markup).toMatch(/Ready by 9:28\sAM to catch 9:30\sAM</);
  });
  it("distinguishes the boarding cutoff and last bus across the repeated hour", () => {
    const s = transitScenario();
    s.arrivalLocal = "2026-11-01T02:00";
    s.plans[0].steps[1].departures = "2026-11-01T01:01-07:00,2026-11-01T01:01-08:00";
    const p = prepare(s, s.plans[0]);
    const durations = [10, 20];
    const latest = backward(p, durations);
    expect(latest).toBe(Date.parse("2026-11-01T08:49Z"));
    const trip = forward(p, latest, durations);
    const bus = trip.rows[1];
    expect(bus.cutoff).toBe(Date.parse("2026-11-01T08:59Z"));
    expect(bus.departure).toBe(Date.parse("2026-11-01T09:01Z"));
    expect(trip.arrival).toBe(Date.parse("2026-11-01T09:21Z"));
    expect(forward(p, latest + 1, durations).arrival).toBe(Infinity);

    const analysis = analyze(s, s.plans[0], 1);

    const markup = renderToStaticMarkup(
      createElement(Timeline, { analysis, scenario: s, leave: latest }),
    );

    expect(markup).toMatch(/Ready by 1:59\sAM UTC-07:00 to catch 1:01\sAM UTC-08:00/);
  });
  it("takes the latest feasible overnight connection from an unordered schedule", () => {
    const s = transitScenario();
    s.arrivalLocal = "2026-10-03T00:30";
    s.plans[0].steps[1].departures =
      "2026-10-03T00:15,2026-10-03T00:00,2026-10-03T00:00,2026-10-02T23:45";
    expect(analyze(s, s.plans[0]).recommendation).toBe(epoch("2026-10-02T23:48"));
    const markup = renderTimeline(s);
    expect(markup).toMatch(/Ready by 11:58\sPM to catch 12:00\sAM \(2026-10-03\)/);
    expect(markup).toMatch(/next: 12:15\sAM \(2026-10-03\)/);
  });
  it("rejects invalid calendar dates and time zones", () => {
    expect(() => parseTime("2026-02-30T08:00", "UTC")).toThrow(/Invalid date/);
    expect(() => parseTime("2026-10-03T08:00", "Not/AZone")).toThrow(/IANA/);
  });
});

describe("distribution and percentile semantics", () => {
  it("triangular inverse respects endpoints and fixed bounds", () => {
    expect(triangular(5, 10, 20, 0)).toBe(5);
    expect(triangular(5, 10, 20, 1)).toBe(20);
    expect(triangular(10, 10, 10, 0.7)).toBe(10);
    expect(triangular(0, 0, 10, 0)).toBe(0);
    expect(triangular(0, 10, 10, 1)).toBe(10);
  });
  it("90% coverage takes the lower 10% departure order statistic, with equality counted", () => {
    const values = Array.from({ length: 100 }, (_, i) => i * MINUTE);
    const d = departureQuantile(values, 0.9);
    expect(d).toBe(10 * MINUTE);
    expect(coverageAt(values, d)).toBe(0.9);
    expect(departureQuantile(values, 1)).toBe(0);
  });
  it("ceil coverage works for a sample count that does not divide the target", () => {
    const values = [0, 1, 2].map((x) => x * MINUTE);
    expect(departureQuantile(values, 0.9)).toBe(0);
  });
  it("rounds toward earlier departure, including negative epoch minutes", () => {
    expect(departureQuantile([MINUTE + 5000], 0.9)).toBe(MINUTE);
    expect(departureQuantile([-5000], 0.9)).toBe(-MINUTE);
  });
  it("counts impossible samples in the denominator rather than dropping them", () => {
    const v = [-Infinity, ...Array.from({ length: 9 }, () => 10 * MINUTE)];
    expect(coverageAt(v, 10 * MINUTE)).toBe(0.9);
    expect(departureQuantile(v, 0.9)).toBe(10 * MINUTE);
    expect(departureQuantile(v, 0.95)).toBeNull();
  });
  it("is repeatable and gets no later when confidence rises", () => {
    const s = airportDemo();
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");
    expect(analyze(s, s.plans[0]).samples).toEqual(a.samples);
    s.confidence = 0.99;
    expect(analyze(s, s.plans[0]).recommendation).toBeLessThanOrEqual(a.recommendation);
    expect(a.coverage).toBeGreaterThanOrEqual(0.9);
  });
  it("the recommendation is never later than the typical quantile for symmetric simple data", () => {
    const s = fixed(30);
    s.plans[0].steps[0].min = 10;
    s.plans[0].steps[0].max = 50;
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");
    assert(a.typical !== null, "Expected a typical departure");
    expect(a.recommendation).toBeLessThan(a.typical);
    expect(a.bounded).toBeLessThanOrEqual(a.recommendation);
  });
});

describe("connections, buffers and constraints", () => {
  it("skips a departed transfer after midnight and counts runs stranded upstream", () => {
    const analysis = overnightTransfer();

    const summary = journeySummary(
      {
        ...analysis,
        durations: [
          [10, 20, 20],
          [11, 20, 20],
        ],
      },
      Date.parse("2026-10-02T23:33Z"),
    );

    assert(summary);
    expect(summary.trip.rows[2]).toMatchObject({
      ready: Date.parse("2026-10-03T00:05Z"),
      departure: Date.parse("2026-10-03T00:10Z"),
      wait: 5,
    });
    expect(summary.trip.arrival).toBe(Date.parse("2026-10-03T00:30Z"));
    expect(summary.connections[1]).toMatchObject({ id: "transfer", miss: 0.5 });
    expect(summary.checkpoints).toEqual([{ id: "transfer", miss: 0.5 }]);
  });

  it("ends the timeline at the missed last bus without a wait or onward connection", () => {
    const summary = journeySummary(overnightTransfer(), Date.parse("2026-10-02T23:33Z") + 1);
    assert(summary);
    expect(summary.trip.arrival).toBe(Infinity);
    expect(summary.connections).toEqual([]);
    expect(summary.trip.rows.map((row) => row.wait)).toEqual([0, 0]);
    expect(summary.trip.rows[1]).toMatchObject({ departure: Infinity, cutoff: null });
  });

  it("boarding cutoff equality catches the bus, 1 ms late misses it", () => {
    const s = transitScenario();
    const p = prepare(s, s.plans[0]);
    expect(forward(p, epoch("2026-10-03T09:18"), [10, 20]).rows[1].departure).toBe(
      epoch("2026-10-03T09:30"),
    );
    expect(forward(p, epoch("2026-10-03T09:18") + 1, [10, 20]).rows[1].departure).toBe(
      epoch("2026-10-03T09:45"),
    );
  });
  it("reports schedules that cannot fit instead of fabricating a departure", () => {
    const s = transitScenario();
    s.arrivalLocal = "2026-10-03T09:00";
    const a = analyze(s, s.plans[0]);
    expect(a.status).toBe("impossible");
    expect(a.recommendation).toBeNull();
    expect(a.impossibleFraction).toBe(1);
  });
  it("reserves the arrival buffer when choosing a connection and the step buffer before boarding", () => {
    const s = transitScenario();
    s.finalBuffer = 15;
    s.plans[0].steps[0].buffer = 5;
    expect(analyze(s, s.plans[0]).recommendation).toBe(epoch("2026-10-03T08:58"));
  });
  it("reports earliest departure conflicts with attainable coverage", () => {
    const s = fixed(60);
    s.earliestLocal = "2026-10-03T07:30";
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");
    expect(a.status).toBe("constraint");
    expect(a.earliestCoverage).toBe(0);
  });
  it("accepts earliest departure equal to the recommendation", () => {
    const s = fixed(60);
    s.earliestLocal = "2026-10-03T07:00";
    expect(analyze(s, s.plans[0]).status).toBe("ready");
  });
  it("backward inversion matches forward feasibility for sampled two-connection trips", () => {
    const s = transitScenario();
    s.arrivalLocal = "2026-10-03T11:00";
    s.plans[0].steps.push({
      ...s.plans[0].steps[1],
      id: "bus2",
      departures: "2026-10-03T10:00\n2026-10-03T10:15\n2026-10-03T10:30",
    });
    const p = prepare(s, s.plans[0]);
    const rng = random(17);

    for (let i = 0; i < 200; i++) {
      const ds = [5 + rng() * 15, 10 + rng() * 20, 15 + rng() * 15];
      const latest = backward(p, ds);
      expect(forward(p, latest, ds).arrival).toBeLessThanOrEqual(p.deadline + 0.01);
      expect(forward(p, latest + 1, ds).arrival).toBeGreaterThan(p.deadline);
    }
  });
  it("reports a missed boarding threshold and no later connection", () => {
    const s = transitScenario();
    s.plans[0].steps[1].departures = "2026-10-03T09:30";
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");

    const summary = journeySummary(
      {
        ...a,
        durations: [
          [10, 20],
          [11, 20],
        ],
      },
      a.recommendation,
    );

    const r = summary?.connections ?? [];
    expect(journeySummary(a, a.recommendation + 1)?.trip.arrival).toBe(Infinity);
    expect(r[0].cutoff).toBe(epoch("2026-10-03T09:28"));
    expect(r[0].miss).toBe(0.5);
    expect(r[0].next).toBeNull();
  });
});

describe("portable files and defensive validation", () => {
  it("rejects inverted durations, NaN and negative buffers", () => {
    const s = fixed();
    s.plans[0].steps[0].min = 100;
    expect(() => validateScenario(s)).toThrow(/fastest/);
    s.plans[0].steps[0].min = NaN;
    expect(() => validateScenario(s)).toThrow(/finite/);
    s.plans[0].steps[0].min = 1;
    s.finalBuffer = -1;
    expect(() => validateScenario(s)).toThrow(/missing or unsupported/);
  });
  it("bounds imports and schedules", () => {
    expect(() => parseScenarioFile(" ".repeat(500001))).toThrow(/too large/);
    const t = transitScenario();
    t.plans[0].steps[1].departures = Array.from({ length: 201 }, () => "2026-10-03T09:00").join(
      "\n",
    );
    expect(analyze(t, t.plans[0]).error).toMatch(/1–200/);
  });
  it("rejects imported invalid dated departures", () => {
    const s = transitScenario();
    s.plans[0].steps[1].departures = "09:15";
    expect(() => parseScenarioFile(exportScenario(s))).toThrow(/full date/);
  });
  it("rejects duplicate plan and step IDs", () => {
    const s = appointmentDemo();
    s.plans[1].id = s.plans[0].id;
    expect(() => validateScenario(s)).toThrow(/unique/);
    const t = fixed();
    t.plans[0].steps.push({ ...t.plans[0].steps[0] });
    expect(() => validateScenario(t)).toThrow(/finite/);
  });
});

describe("intermediate completion cutoffs", () => {
  it("enforces a checkpoint before the post-step buffer, with inclusive equality", () => {
    const s = fixed(10);
    s.plans[0].steps[0].buffer = 20;
    s.plans[0].steps[0].finishByLocal = "2026-10-03T07:00";
    s.plans[0].steps.push({
      ...s.plans[0].steps[0],
      id: "after",
      buffer: 0,
      finishByLocal: "",
    });
    const p = prepare(s, s.plans[0]);
    const latest = backward(p, [10, 10]);
    expect(latest).toBe(epoch("2026-10-03T06:50"));
    const trip = forward(p, latest, [10, 10]);
    expect(trip.rows[0].completed).toBe(epoch("2026-10-03T07:00"));
    expect(trip.rows[0].end).toBe(epoch("2026-10-03T07:20"));
    expect(trip.missedCutoffs).toEqual([]);
    const late = forward(p, latest + 1, [10, 10]);
    expect(late.arrival).toBeLessThan(p.deadline);
    expect(late.missedCutoffs).toEqual([s.plans[0].steps[0].id]);
  });
  it("ignores a nonbinding later checkpoint and tightens transit arrival cutoffs", () => {
    const s = transitScenario();
    const original = analyze(s, s.plans[0]).recommendation;
    assert(original !== null, "Expected an original departure");
    s.plans[0].steps[1].finishByLocal = "2026-10-03T11:00";
    expect(analyze(s, s.plans[0]).recommendation).toBe(original);
    s.plans[0].steps[1].finishByLocal = "2026-10-03T09:45";
    expect(analyze(s, s.plans[0]).recommendation).toBe(epoch("2026-10-03T09:03"));
    s.plans[0].steps[1].finishByLocal = "2026-10-03T09:00";
    expect(analyze(s, s.plans[0]).status).toBe("impossible");
  });
  it("checks every checkpoint when inverting stochastic two-connection trips", () => {
    const s = transitScenario();
    s.arrivalLocal = "2026-10-03T11:00";
    s.plans[0].steps[0].finishByLocal = "2026-10-03T09:20";
    s.plans[0].steps[1].finishByLocal = "2026-10-03T09:55";
    s.plans[0].steps.push({
      ...s.plans[0].steps[1],
      id: "bus2",
      departures: "2026-10-03T10:00\n2026-10-03T10:15",
      finishByLocal: "2026-10-03T10:40",
    });
    const p = prepare(s, s.plans[0]);
    const rng = random(91);

    for (let i = 0; i < 200; i++) {
      const ds = [5 + rng() * 15, 10 + rng() * 20, 15 + rng() * 15];
      const latest = backward(p, ds);

      if (!Number.isFinite(latest)) {
        continue;
      }

      const trip = forward(p, latest, ds);
      expect(trip.arrival).toBeLessThanOrEqual(p.deadline + 0.01);
      expect(trip.missedCutoffs).toEqual([]);
      const late = forward(p, latest + 1, ds);
      expect(late.arrival > p.deadline || late.missedCutoffs.length > 0).toBe(true);
    }
  });
  it("counts checkpoint failure separately and includes it in total coverage", () => {
    const s = fixed(10);
    s.plans[0].steps[0].finishByLocal = "2026-10-03T07:00";
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");
    expect(journeySummary(a, a.recommendation)?.checkpoints[0].miss).toBe(0);
    expect(journeySummary(a, a.recommendation + MINUTE)?.checkpoints[0].miss).toBe(1);
    expect(coverageAt(a.samples, a.recommendation + MINUTE)).toBe(0);
  });
  it("resolves overnight and DST checkpoint dates rather than comparing clock strings", () => {
    const s = fixed(60);
    s.arrivalLocal = "2026-10-03T03:00";
    s.plans[0].steps[0].finishByLocal = "2026-10-03T00:30";
    expect(analyze(s, s.plans[0]).recommendation).toBe(epoch("2026-10-02T23:30"));
    s.plans[0].steps[0].finishByLocal = "2026-03-08T02:30";
    expect(analyze(s, s.plans[0]).error).toMatch(/finish-by.*does not exist/);
    s.arrivalLocal = "2026-11-01T04:00";
    s.plans[0].steps[0].finishByLocal = "2026-11-01T01:30";
    expect(analyze(s, s.plans[0]).error).toMatch(/occurs twice/);
    s.plans[0].steps[0].finishByLocal = "2026-11-01T01:30-08:00";
    expect(analyze(s, s.plans[0]).recommendation).toBe(Date.parse("2026-11-01T08:30:00Z"));
  });
});

describe("linked-delay stress model", () => {
  it("makes identical distributions move exactly together at full linkage", () => {
    const s = twoSteps();
    s.linkedDelays = 1;
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");
    expect(a.durations.every(([first, second]) => first === second)).toBe(true);
    expect(analyze(s, s.plans[0]).samples).toEqual(a.samples);
    expect(a.coverage).toBeGreaterThanOrEqual(s.confidence);
  });
  it("mixes independent and shared-percentile runs without changing marginal bounds", () => {
    const s = twoSteps();
    s.linkedDelays = 0.5;
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");

    const linkedFraction = a.durations.filter(([x, y]) => x === y).length / a.durations.length;

    expect(linkedFraction).toBeGreaterThan(0.46);
    expect(linkedFraction).toBeLessThan(0.54);

    for (let j = 0; j < 2; j++) {
      const values = a.durations.map((ds) => ds[j]);
      expect(Math.min(...values)).toBeGreaterThanOrEqual(5);
      expect(Math.max(...values)).toBeLessThanOrEqual(40);
      const mean = values.reduce((n, v) => n + v, 0) / values.length;
      expect(Math.abs(mean - (5 + 20 + 40) / 3)).toBeLessThan(0.4);
    }
  });
  it("moves the high-coverage departure earlier for linked identical simple steps", () => {
    const s = twoSteps();
    const independent = analyze(s, s.plans[0]).recommendation;
    assert(independent !== null, "Expected an independent departure");
    s.linkedDelays = 1;
    expect(analyze(s, s.plans[0]).recommendation).toBeLessThan(independent);
  });
  it("enforces checkpoints and target coverage under partial linkage", () => {
    const s = twoSteps();
    s.linkedDelays = 0.7;
    s.plans[0].steps[0].finishByLocal = "2026-10-03T07:00";
    const a = analyze(s, s.plans[0]);
    assert(a.prepared !== null && a.recommendation !== null, "Expected a runnable analysis");

    const { prepared, recommendation } = a;

    const successes =
      a.durations.filter((ds) => {
        const t = forward(prepared, recommendation, ds);

        return t.arrival <= prepared.deadline + 0.01 && t.missedCutoffs.length === 0;
      }).length / a.durations.length;

    expect(successes).toBeGreaterThanOrEqual(s.confidence);
    expect(successes).toBe(a.coverage);
  });
});

describe("version 2 migration", () => {
  it("loads a legacy v1 file with independent defaults and no checkpoints", () => {
    const s = airportDemo();
    delete s.linkedDelays;

    for (const p of s.plans) {
      for (const step of p.steps) {
        delete step.finishByLocal;
      }
    }

    const original = analyze(s, s.plans[0]).samples;

    const loaded = parseScenarioFile(
      JSON.stringify({ format: "leavewell", version: 1, scenario: s }),
    );

    expect(loaded.linkedDelays).toBe(0);
    expect(loaded.plans.every((p) => p.steps.every((step) => step.finishByLocal === ""))).toBe(
      true,
    );
    expect(analyze(loaded, loaded.plans[0]).samples).toEqual(original);
    expect(s.linkedDelays).toBeUndefined();
  });
  it("roundtrips linked assumptions and exact-offset checkpoints with version 2", () => {
    const s = fixed();
    s.linkedDelays = 0.6;
    s.plans[0].steps[0].finishByLocal = "2026-10-03T07:00-07:00";
    const raw = exportScenario(s);
    expect(JSON.parse(raw)).toMatchObject({ version: 2 });
    expect(parseScenarioFile(raw)).toEqual(s);
  });
  it("rejects invalid linkage, malformed checkpoint fields and nonexistent imported dates", () => {
    const s = fixed();

    for (const invalid of [-1, 1.1, NaN]) {
      s.linkedDelays = invalid;
      expect(() => validateScenario(s)).toThrow(/missing or unsupported/);
    }

    s.linkedDelays = 0;
    s.plans[0].steps[0].finishByLocal = "x".repeat(41);
    expect(() => validateScenario(s)).toThrow(/finite/);
    s.plans[0].steps[0].finishByLocal = "2026-03-08T02:30";
    expect(() => parseScenarioFile(exportScenario(s))).toThrow(/does not exist/);
  });
});

function twoSteps() {
  const s = fixed(20);
  s.plans[0].steps[0].min = 5;
  s.plans[0].steps[0].max = 40;
  s.plans[0].steps.push({ ...s.plans[0].steps[0], id: "second" });

  return s;
}

describe("reusing a saved journey", () => {
  it("blocks a workable copied service until confirmed", () => {
    const copy = reuseScenario(transitScenario(), "2027-01-04", "America/New_York");
    const plan = copy.plans[0];
    expect(analyze(copy, plan).recommendation).toBeNull();
    plan.steps[1].departuresUnconfirmed = false;
    expect(analyze(copy, plan).recommendation).toBe(Date.parse("2027-01-04T09:18-05:00"));
  });

  it("preserves overnight dates and rejects a shifted spring gap", () => {
    const source = transitScenario();
    source.earliestLocal = "2026-10-02T23:55";
    source.plans[0].steps[1].departures = "2026-10-03T09:30Z";
    const copy = reuseScenario(source, "2027-03-14", "America/Los_Angeles");
    expect(copy.earliestLocal).toBe("2027-03-13T23:55");
    copy.plans[0].steps[1].departuresUnconfirmed = false;
    expect(analyze(copy, copy.plans[0]).error).toContain("02:30 does not exist");
  });

  it("requires a fresh occurrence for a repeated finish-by time", () => {
    const source = fixed();
    source.disambiguation = "earlier";
    source.plans[0].steps[0].finishByLocal = "2026-10-03T01:30";
    const copy = reuseScenario(source, "2026-11-01", "America/New_York");
    expect(analyze(copy, copy.plans[0]).error).toContain("01:30 occurs twice");
    copy.disambiguation = "later";
    expect(analyze(copy, copy.plans[0]).recommendation).toBe(Date.parse("2026-11-01T05:30Z"));
  });
});

describe("reused work", () => {
  it("reports each sensitivity as the gain from fixing that step at its typical duration", () => {
    const s = airportDemo();
    const [plan] = s.plans;
    const { recommendation, sensitivities } = analyze(s, plan);
    assert(recommendation !== null);

    for (const { id, minutes } of sensitivities) {
      const fixedPlan = {
        ...plan,
        steps: plan.steps.map((x) => (x.id === id ? { ...x, min: x.mode, max: x.mode } : x)),
      };

      const fixedStep = analyze({ ...s, plans: [fixedPlan, s.plans[1]] }, fixedPlan);
      assert(fixedStep.recommendation !== null);
      expect(minutes, id).toBe((fixedStep.recommendation - recommendation) / MINUTE);
    }

    expect(sensitivities.some(({ minutes }) => minutes > 0)).toBe(true);
  });

  it("recomputes only the edited plan, and nothing when only text or the selection changes", () => {
    const s = airportDemo();
    const [rail, drive] = analyzePlans(s);
    const renamed = { ...s, name: "Renamed", assumption: "", activePlanId: "drive-plan" };
    const [renamedRail, renamedDrive] = analyzePlans(renamed);
    expect(renamedRail).toBe(rail);
    expect(renamedDrive).toBe(drive);

    const [first, ...others] = s.plans[1].steps;
    const slower = { ...s.plans[1], steps: [{ ...first, mode: 60 }, ...others] };
    const [sameRail, slowerDrive] = analyzePlans({ ...s, plans: [s.plans[0], slower] });
    expect(sameRail).toBe(rail);
    expect(slowerDrive.recommendation).toBeLessThan(drive.recommendation ?? 0);
  });

  it.each<Partial<Scenario>>([
    { arrivalLocal: "2026-10-03T08:15" },
    { timeZone: "America/New_York" },
    { disambiguation: "later" },
    { earliestLocal: "2026-10-03T07:00" },
    { confidence: 0.99 },
    { linkedDelays: 1 },
    { finalBuffer: 25 },
    { name: "" },
  ])("does not show a stale result after changing %o", (patch) => {
    const s = airportDemo();
    analyzePlans(s);
    const edited = { ...s, ...patch };
    expect(analyzePlans(edited)).toEqual(edited.plans.map((plan) => analyze(edited, plan)));
  });

  it("keeps a repeated clock time distinct per zone and occurrence", () => {
    const repeated = "2026-11-01T01:30";
    const pacific = "America/Los_Angeles";
    const earlier = parseTime(repeated, pacific, "earlier");
    expect(parseTime(repeated, pacific, "later") - earlier).toBe(60 * MINUTE);
    expect(earlier - parseTime(repeated, "America/Denver", "earlier")).toBe(60 * MINUTE);
    expect(() => parseTime(repeated, pacific)).toThrow("occurs twice");
  });
});
