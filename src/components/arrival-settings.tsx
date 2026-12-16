import type { Scenario } from "../model";
import { isDisambiguation, LIMITS } from "../model";
import { Field, NumberField } from "./field";

function dateInputType(value: string) {
  return !value || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)
    ? "datetime-local"
    : "text";
}

export default function ArrivalSettings({ scenario, update }: ArrivalSettingsProps) {
  return (
    <>
      <section className="arrival-settings" aria-label="Arrival and model settings">
        <div className="arrival-fields">
          <Field label="Hard arrival deadline">
            <input
              type={dateInputType(scenario.arrivalLocal)}
              value={scenario.arrivalLocal}
              onChange={(e) => update({ arrivalLocal: e.target.value })}
            />
          </Field>
          <Field label="Time zone">
            <input
              list="zones"
              maxLength={LIMITS.name}
              value={scenario.timeZone}
              onChange={(e) => update({ timeZone: e.target.value })}
            />
            <datalist id="zones">
              {[
                "America/Los_Angeles",
                "America/New_York",
                "America/Chicago",
                "America/Denver",
                "Europe/London",
                "Europe/Paris",
                "Asia/Tokyo",
                "Australia/Sydney",
                "UTC",
              ].map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </datalist>
          </Field>
        </div>
        <div className="confidence-control">
          <label htmlFor="confidence">
            Model coverage target <strong>{Math.round(scenario.confidence * 100)}%</strong>
          </label>
          <input
            id="confidence"
            type="range"
            min={50}
            max={100}
            step={1}
            value={Math.round(scenario.confidence * 100)}
            onChange={(e) => update({ confidence: Number(e.target.value) / 100 })}
          />
          <div className="range-endpoints">
            <span>50% · less margin</span>
            <span>100% · all sampled runs</span>
          </div>
        </div>
        <NumberField
          label="Arrival buffer"
          max={LIMITS.buffer}
          value={scenario.finalBuffer}
          onChange={(finalBuffer) => update({ finalBuffer })}
        />
      </section>
      <details className="time-settings">
        <summary>Time settings & assumptions</summary>
        <div className="advanced-settings">
          <div className="two-fields">
            <Field
              label="Earliest allowed departure"
              hint="Optional constraint. Include a date for overnight trips."
            >
              <input
                type={dateInputType(scenario.earliestLocal)}
                value={scenario.earliestLocal}
                onChange={(e) => update({ earliestLocal: e.target.value })}
              />
            </Field>
            <Field
              label="Repeated clock times (DST)"
              hint="Spring-forward times that do not exist are always rejected."
            >
              <select
                value={scenario.disambiguation}
                onChange={(e) => {
                  const value = e.target.value;

                  if (isDisambiguation(value)) {
                    update({ disambiguation: value });
                  }
                }}
              >
                <option value="reject">Require an explicit choice</option>
                <option value="earlier">First occurrence (earlier)</option>
                <option value="later">Second occurrence (later)</option>
              </select>
            </Field>
          </div>
          <div className="confidence-control linked-control">
            <label htmlFor="linked-delays">
              Linked-delay stress test{" "}
              <strong>{Math.round((scenario.linkedDelays ?? 0) * 100)}%</strong>
            </label>
            <input
              id="linked-delays"
              type="range"
              min={0}
              max={100}
              step={10}
              value={Math.round((scenario.linkedDelays ?? 0) * 100)}
              onChange={(e) => update({ linkedDelays: Number(e.target.value) / 100 })}
            />
            <div className="range-endpoints">
              <span>0% · independent</span>
              <span>100% · move together</span>
            </div>
            <p className="field-note">
              In this fraction of runs, all steps share the same duration percentile. Other runs
              stay independent. Each step keeps its original range and triangular distribution. This
              stress test is an assumption, not a measured correlation.
            </p>
          </div>
          <Field
            label="Your assumptions"
            hint="Tell future you what the model includes, and what it leaves out."
          >
            <textarea
              rows={3}
              maxLength={LIMITS.assumption}
              value={scenario.assumption}
              onChange={(e) => update({ assumption: e.target.value })}
            />
          </Field>
        </div>
      </details>
    </>
  );
}

type ArrivalSettingsProps = {
  scenario: Scenario;
  update: (patch: Partial<Scenario>) => void;
};
