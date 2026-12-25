import { stepKindPresentation } from "../step-kinds";
import { isStepKind, LIMITS, STEP_KINDS } from "../model";
import { ArrowDown, ArrowUp, ChevronDown, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Step } from "../model";
import { Field, NumberField } from "./field";

/** A cleared number field holds NaN until the traveler types again. */
const minutesLabel = (minutes: number) => (Number.isFinite(minutes) ? minutes : "—");

export default function StepEditor({
  step,
  index,
  total,
  onChange,
  onMove,
  onDelete,
}: StepEditorProps) {
  const [open, setOpen] = useState(false);
  const { icon: Icon, name } = stepKindPresentation[step.kind];
  const update = (patch: Partial<Step>) => onChange({ ...step, ...patch });

  return (
    <div className={`step-editor ${open ? "expanded" : ""}`}>
      <button
        type="button"
        className="step-toggle"
        aria-expanded={open}
        aria-controls={`editor-${step.id}`}
        onClick={() => setOpen(!open)}
      >
        <span className={`step-icon ${step.kind}`}>
          <Icon size={19} />
        </span>
        <span className="step-description">
          <strong>{step.label || "Unnamed step"}</strong>
          <span>
            {name}
            {step.kind === "transit" && step.departuresUnconfirmed ? " · Confirm departures" : ""}
            {step.buffer > 0 ? ` · +${step.buffer} min buffer` : ""}
            {step.finishByLocal ? " · finish-by cutoff" : ""}
          </span>
        </span>
        <span className="step-range">
          <strong>
            {minutesLabel(step.mode)}
            <small> min</small>
          </strong>
          <span>
            {minutesLabel(step.min)}–{minutesLabel(step.max)} range
          </span>
        </span>
        <ChevronDown size={17} className={open ? "rotate" : ""} />
      </button>
      {open && (
        <div id={`editor-${step.id}`} className="step-body">
          <div className="two-fields">
            <Field label="Step name">
              <input
                maxLength={LIMITS.name}
                value={step.label}
                onChange={(e) => update({ label: e.target.value })}
              />
            </Field>
            <Field label="Step type">
              <select
                value={step.kind}
                onChange={(e) => {
                  const value = e.target.value;

                  if (isStepKind(value)) {
                    update({ kind: value });
                  }
                }}
              >
                {STEP_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {stepKindPresentation[kind].name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="three-fields">
            <NumberField label="Fastest" value={step.min} onChange={(min) => update({ min })} />
            <NumberField label="Typical" value={step.mode} onChange={(mode) => update({ mode })} />
            <NumberField label="Slowest" value={step.max} onChange={(max) => update({ max })} />
          </div>
          <p className="field-note">
            Typical is the most likely duration. Fastest ≤ typical ≤ slowest; the model samples
            between these bounds.
          </p>
          <div className="two-fields">
            <NumberField
              label="Buffer after this step"
              max={LIMITS.buffer}
              value={step.buffer}
              onChange={(buffer) => update({ buffer })}
            />
            {step.kind === "transit" && (
              <NumberField
                label="Boarding margin before departure"
                max={LIMITS.boardingBuffer}
                value={step.boardingBuffer}
                onChange={(boardingBuffer) => update({ boardingBuffer })}
              />
            )}
          </div>
          <Field
            label="Finish this step by"
            hint="Optional dated cutoff in the scenario time zone (for example, 2026-10-03T07:15). Completion must meet this time; the post-step buffer comes afterward. Leave blank for no cutoff."
          >
            <input
              type="text"
              inputMode="text"
              maxLength={LIMITS.date}
              value={step.finishByLocal ?? ""}
              onChange={(e) => update({ finishByLocal: e.target.value })}
            />
          </Field>
          {step.kind === "transit" && (
            <Field
              label="Scheduled departures"
              hint="One full date + time per line, in the scenario time zone. Add an offset (−07:00 or −08:00) to distinguish repeated times. Only these departures exist in the model."
            >
              <textarea
                className="schedule-input"
                rows={5}
                maxLength={LIMITS.departuresText}
                spellCheck={false}
                value={step.departures}
                onChange={(e) => update({ departures: e.target.value })}
              />
            </Field>
          )}
          {step.kind === "transit" && step.departuresUnconfirmed && (
            <div className="two-fields">
              <button
                type="button"
                className="button"
                onClick={() => update({ departuresUnconfirmed: false })}
              >
                Confirm departures
              </button>
              <button
                type="button"
                className="button"
                onClick={() => update({ departures: "", departuresUnconfirmed: false })}
              >
                Clear and replace
              </button>
            </div>
          )}
          <div className="step-actions">
            <span>
              Step {index + 1} of {total}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label={`Move ${step.label} up`}
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <ArrowUp size={17} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Move ${step.label} down`}
              disabled={index === total - 1}
              onClick={() => onMove(1)}
            >
              <ArrowDown size={17} />
            </button>
            <button
              type="button"
              className="text-button danger"
              disabled={total === 1}
              onClick={onDelete}
            >
              <Trash2 size={15} />
              Remove step
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type StepEditorProps = {
  step: Step;
  index: number;
  total: number;
  onChange: (s: Step) => void;
  onMove: (d: number) => void;
  onDelete: () => void;
};
