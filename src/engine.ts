import { errorMessage } from "./model";
import type { Plan, Scenario, Step } from "./model";
import { MINUTE } from "./time";
import { prepareTiming } from "./prepare";
import type { PreparedPlan, PreparedStep } from "./prepare";
import { validateScenario } from "./validation";

export const SAMPLE_COUNT = 4096;

export const SEED = 0x1eaf2026;

export interface TimelineRow {
  step: Step;
  start: number;
  end: number;
  completed: number;
  finishBy: number | null;
  ready: number;
  departure: number | null;
  cutoff: number | null;
  wait: number;
}

export interface ForwardResult {
  arrival: number;
  rows: TimelineRow[];
  missedCutoffs: string[];
}

export interface Sensitivity {
  id: string;
  label: string;
  minutes: number;
  range: number;
  kind: Step["kind"];
}

export interface Analysis {
  planId: string;
  error: string | null;
  prepared: PreparedPlan | null;
  recommendation: number | null;
  typical: number | null;
  bounded: number | null;
  coverage: number;
  earliestCoverage: number | null;
  impossibleFraction: number;
  status: "ready" | "constraint" | "impossible" | "invalid";
  samples: number[];
  durations: number[][];
  sensitivities: Sensitivity[];
}

export function random(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function triangular(min: number, mode: number, max: number, u: number): number {
  if (min === max) {
    return min;
  }

  const split = (mode - min) / (max - min);

  return u < split
    ? min + Math.sqrt(u * (max - min) * (mode - min))
    : max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

export function prepare(scenario: Scenario, plan: Plan): PreparedPlan {
  validateScenario(scenario);

  return prepareTiming(scenario, plan);
}

/** Latest moment a step can begin and still hand over by `latest`; -Infinity when it cannot. */
function latestStart(step: PreparedStep, latest: number, duration: number): number {
  // The checkpoint bounds completion; the fixed buffer happens afterward.
  const start =
    Math.min(latest - step.buffer * MINUTE, step.finishBy ?? Infinity) - duration * MINUTE;

  if (step.kind !== "transit") {
    return start;
  }

  return lastDeparture(step.schedule, start) - step.boardingBuffer * MINUTE;
}

/** Binary search of an ascending timetable for the last entry at or before `time`. */
function lastDeparture(schedule: number[], time: number): number {
  let low = 0;
  let high = schedule.length;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if (schedule[middle] <= time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low === 0 ? -Infinity : schedule[low - 1];
}

/** Invert each monotone FIFO step, including timetable discontinuities. */
export function backward(prepared: PreparedPlan, durations: number[]): number {
  let latest = prepared.deadline;

  for (let j = prepared.steps.length - 1; j >= 0; j--) {
    latest = latestStart(prepared.steps[j], latest, durations[j]);
  }

  return latest;
}

/** Every run's latest departure, as sampled and again with each step frozen at its mode. */
function simulate(prepared: PreparedPlan, durations: number[][]) {
  const { steps, deadline } = prepared;
  const samples = Array.from({ length: durations.length }, () => 0);
  const frozen = steps.map(() => new Float64Array(durations.length));
  // starts[j] is when step j must begin; the extra last entry is the deadline.
  const starts = new Float64Array(steps.length + 1);
  starts[steps.length] = deadline;

  for (const [run, ds] of durations.entries()) {
    for (let j = steps.length - 1; j >= 0; j--) {
      starts[j] = latestStart(steps[j], starts[j + 1], ds[j]);
    }

    samples[run] = starts[0];

    for (let j = 0; j < steps.length; j++) {
      let latest = latestStart(steps[j], starts[j + 1], steps[j].mode);
      let k = j;

      // Once a replay rejoins the sampled run, such as at the same train, the rest is identical.
      while (k > 0 && latest !== starts[k]) {
        k--;
        latest = latestStart(steps[k], latest, ds[k]);
      }

      frozen[j][run] = k > 0 ? starts[0] : latest;
    }
  }

  return { samples, frozen };
}

export function forward(prepared: PreparedPlan, leave: number, durations: number[]): ForwardResult {
  let current = leave;
  const rows: TimelineRow[] = [];
  const missedCutoffs: string[] = [];

  for (let j = 0; j < prepared.steps.length; j++) {
    const s = prepared.steps[j];

    // A missed last departure strands the trip, but later checkpoints still fail.
    if (current === Infinity) {
      if (s.finishBy !== null) {
        missedCutoffs.push(s.id);
      }

      continue;
    }

    const ready = current;
    let departure: number | null = null;
    let cutoff: number | null = null;

    if (s.kind === "transit") {
      const readyAt = current + s.boardingBuffer * MINUTE;
      departure = s.schedule.find((t) => t >= readyAt) ?? Infinity;
      cutoff = departure === Infinity ? null : departure - s.boardingBuffer * MINUTE;
      current = departure;
    }

    const start = current;
    const completed = current + durations[j] * MINUTE;
    current = completed + s.buffer * MINUTE;

    // Allow only sub-millisecond floating-point roundoff at inclusive equality.
    if (s.finishBy !== null && completed > s.finishBy + 0.01) {
      missedCutoffs.push(s.id);
    }

    rows.push({
      step: s,
      start,
      end: current,
      completed,
      finishBy: s.finishBy,
      ready,
      departure,
      cutoff,
      wait: departure === Infinity ? 0 : (start - ready) / MINUTE,
    });
  }

  return { arrival: current, rows, missedCutoffs };
}

/** Inclusive lower-tail order statistic: at least ceil(p*n) sampled latest times >= d. */
export function departureQuantile(samples: ArrayLike<number>, confidence: number): number | null {
  if (!samples.length) {
    return null;
  }

  // Typed arrays sort numerically without a comparator, which is several times faster.
  // oxlint-disable-next-line unicorn/no-array-sort -- Sort only a fresh copy; preserve the existing ES2022 browser target.
  const sorted = Float64Array.from(samples).sort();
  const index = samples.length - Math.ceil(confidence * samples.length);
  const value = sorted[Math.max(0, index)];

  return Number.isFinite(value) ? Math.floor(value / MINUTE) * MINUTE : null;
}

export function coverageAt(samples: number[], departure: number | null): number {
  return departure === null || !Number.isFinite(departure)
    ? 0
    : samples.filter((t) => t >= departure).length / samples.length;
}

export function analyze(scenario: Scenario, plan: Plan, count = SAMPLE_COUNT): Analysis {
  const base: Analysis = {
    planId: plan.id,
    error: null,
    prepared: null,
    recommendation: null,
    typical: null,
    bounded: null,
    coverage: 0,
    earliestCoverage: null,
    impossibleFraction: 0,
    status: "invalid",
    samples: [],
    durations: [],
    sensitivities: [],
  };

  try {
    const prepared = prepare(scenario, plan);
    const rng = random(SEED);
    const linkageRng = random(SEED ^ 0x57e55);

    const durations = Array.from({ length: count }, () => {
      const linked = linkageRng() < (scenario.linkedDelays ?? 0);
      const shared = linkageRng();

      return prepared.steps.map((s) => {
        const independent = rng(); // Keep the original draw stream at every setting.

        return triangular(s.min, s.mode, s.max, linked ? shared : independent);
      });
    });

    const { samples, frozen } = simulate(prepared, durations);
    const recommendation = departureQuantile(samples, scenario.confidence);

    const typical = backward(
      prepared,
      prepared.steps.map((s) => s.mode),
    );

    const bounded = backward(
      prepared,
      prepared.steps.map((s) => s.max),
    );

    const earliestCoverage =
      prepared.earliest === null ? null : coverageAt(samples, prepared.earliest);

    const sensitivities = prepared.steps
      .map((step, j) => {
        const fixedDeparture = departureQuantile(frozen[j], scenario.confidence);

        return {
          id: step.id,
          label: step.label,
          kind: step.kind,
          range: step.max - step.min,
          minutes:
            recommendation === null || fixedDeparture === null
              ? 0
              : Math.max(0, Math.round((fixedDeparture - recommendation) / MINUTE)),
        };
      })
      // oxlint-disable-next-line unicorn/no-array-sort -- Sort only a fresh or copied array; preserve the existing ES2022 browser target.
      .sort((a, b) => b.minutes - a.minutes || b.range - a.range);

    return {
      ...base,
      prepared,
      recommendation,
      typical: Number.isFinite(typical) ? typical : null,
      bounded: Number.isFinite(bounded) ? Math.floor(bounded / MINUTE) * MINUTE : null,
      samples,
      durations,
      sensitivities,
      coverage: coverageAt(samples, recommendation),
      earliestCoverage,
      impossibleFraction: samples.filter((t) => !Number.isFinite(t)).length / count,
      status:
        recommendation === null
          ? "impossible"
          : prepared.earliest !== null && recommendation < prepared.earliest
            ? "constraint"
            : "ready",
    };
  } catch (error) {
    return { ...base, error: errorMessage(error) };
  }
}

const reusable = new WeakMap<Plan, ReusableAnalysis>();

/** Analyze every plan, reusing results for plans an edit did not touch. Plans must be immutable. */
export function analyzePlans(scenario: Scenario): Analysis[] {
  try {
    validateScenario(scenario);
  } catch {
    // One invalid field makes every plan invalid, so nothing can be reused.
    return scenario.plans.map((plan) => analyze(scenario, plan));
  }

  // Blank only what cannot affect a result, so a new scenario field is an input by default.
  const inputs = JSON.stringify({
    ...scenario,
    id: "",
    name: "",
    assumption: "",
    activePlanId: "",
    plans: [],
  });

  return scenario.plans.map((plan) => {
    const known = reusable.get(plan);

    if (known?.inputs === inputs) {
      return known.analysis;
    }

    const analysis = analyze(scenario, plan);
    reusable.set(plan, { inputs, analysis });

    return analysis;
  });
}

export function journeySummary(analysis: Analysis, leave: number) {
  if (!analysis.prepared) {
    return null;
  }

  const p = analysis.prepared;

  const trip = forward(
    p,
    leave,
    p.steps.map((step) => step.mode),
  );

  const runs = analysis.durations.map((durations) => forward(p, leave, durations));

  const connections: ConnectionRisk[] = trip.rows.flatMap((row, index) => {
    const { cutoff, departure } = row;

    if (cutoff === null || departure === null || !Number.isFinite(departure)) {
      return [];
    }

    return [
      {
        id: row.step.id,
        cutoff,
        miss: runs.length
          ? runs.filter((run) => (run.rows[index]?.ready ?? Infinity) > cutoff).length / runs.length
          : 0,
        next: p.steps[index].schedule.find((time) => time > departure) ?? null,
      },
    ];
  });

  const checkpoints: CheckpointRisk[] = p.steps
    .filter((step) => step.finishBy !== null)
    .map((step) => ({
      id: step.id,
      miss: runs.length
        ? runs.filter((run) => run.missedCutoffs.includes(step.id)).length / runs.length
        : 0,
    }));

  return { trip, connections, checkpoints };
}

export function histogram(samples: number[], bins = 28): Histogram | null {
  const values = samples.filter(Number.isFinite);

  if (!values.length) {
    return null;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);

  const width = Math.max(max - min, MINUTE);
  const counts = Array.from({ length: bins }, () => 0);

  for (const v of values) {
    counts[Math.min(bins - 1, Math.floor(((v - min) / width) * bins))]++;
  }

  return { min, max: Math.max(max, min + MINUTE), counts };
}

interface ReusableAnalysis {
  inputs: string;
  analysis: Analysis;
}

interface ConnectionRisk {
  id: string;
  cutoff: number;
  miss: number;
  next: number | null;
}

interface Histogram {
  min: number;
  max: number;
  counts: number[];
}

interface CheckpointRisk {
  id: string;
  miss: number;
}
