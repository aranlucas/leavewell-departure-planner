import { Check, Plus, Trash2 } from "lucide-react";
import type { Analysis } from "../engine";
import { LIMITS, newStep, STEP_KINDS, uid } from "../model";
import type { Plan, Scenario } from "../model";
import { stepKindPresentation } from "../step-kinds";
import { timeLabel } from "../time";
import { Field } from "./field";
import StepEditor from "./step-editor";

const planStatusLabel: Record<Analysis["status"], string> = {
  ready: "",
  constraint: " · constraint conflict",
  impossible: " · impossible",
  invalid: " · check inputs",
};

export default function PlanEditor({ scenario, active, analyses, update }: PlanEditorProps) {
  const updatePlan = (plan: Plan) =>
    update({ plans: scenario.plans.map((p) => (p.id === plan.id ? plan : p)) });

  const duplicate = () => {
    const plan = {
      ...structuredClone(active),
      id: uid(),
      name: `${active.name} copy`.slice(0, LIMITS.name),
      steps: active.steps.map((s) => ({ ...s, id: uid() })),
    };

    update({ plans: [...scenario.plans, plan], activePlanId: plan.id });
  };

  const move = (index: number, direction: number) => {
    const steps = [...active.steps];
    [steps[index], steps[index + direction]] = [steps[index + direction], steps[index]];
    updatePlan({ ...active, steps });
  };

  return (
    <>
      <section className="plans-section" aria-label="Alternative plans">
        <div className="section-heading">
          <h2>Choose your route</h2>
          <button
            type="button"
            className="text-button"
            disabled={scenario.plans.length >= LIMITS.plans}
            onClick={duplicate}
          >
            <Plus size={15} />
            Add alternative
          </button>
        </div>
        <div className="plan-options">
          {scenario.plans.map((p, i) => (
            <button
              type="button"
              key={p.id}
              className={`plan-option ${active.id === p.id ? "selected" : ""}`}
              aria-pressed={active.id === p.id}
              onClick={() => update({ activePlanId: p.id })}
            >
              <span>
                <strong>{p.name}</strong>
                <small>
                  {p.steps.length} steps{planStatusLabel[analyses[i].status]}
                </small>
              </span>
              <span className="plan-time">
                {timeLabel(analyses[i].recommendation, scenario.timeZone)}
                {active.id === p.id && <Check size={15} />}
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="journey-editor" aria-labelledby="journey-title">
        <div className="section-heading">
          <div>
            <h2 id="journey-title">Everything between here & there</h2>
            <p>Tap a step to edit durations, buffers, departures, or finish-by cutoffs.</p>
          </div>
        </div>
        <div className="plan-name-row">
          <Field label="Plan name">
            <input
              maxLength={LIMITS.name}
              value={active.name}
              onChange={(e) => updatePlan({ ...active, name: e.target.value })}
            />
          </Field>
          {scenario.plans.length > 1 && (
            <button
              type="button"
              className="icon-button danger"
              aria-label="Remove selected plan"
              onClick={() => {
                const remaining = scenario.plans.filter((p) => p.id !== active.id);
                const next = remaining[0];

                if (next) {
                  update({ plans: remaining, activePlanId: next.id });
                }
              }}
            >
              <Trash2 size={17} />
            </button>
          )}
        </div>
        <div className="steps-list">
          {active.steps.map((step, i) => (
            <StepEditor
              key={step.id}
              step={step}
              index={i}
              total={active.steps.length}
              onChange={(changed) =>
                updatePlan({
                  ...active,
                  steps: active.steps.map((s) => (s.id === changed.id ? changed : s)),
                })
              }
              onMove={(d) => move(i, d)}
              onDelete={() =>
                updatePlan({
                  ...active,
                  steps: active.steps.filter((s) => s.id !== step.id),
                })
              }
            />
          ))}
        </div>
        <div className="add-step-row">
          <span>Add a step</span>
          {STEP_KINDS.map((kind) => (
            <button
              type="button"
              key={kind}
              className="button small-button"
              disabled={active.steps.length >= LIMITS.steps}
              onClick={() =>
                updatePlan({
                  ...active,
                  steps: [...active.steps, newStep(kind)],
                })
              }
            >
              <Plus size={13} />
              {stepKindPresentation[kind].addLabel}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

type PlanEditorProps = {
  scenario: Scenario;
  active: Plan;
  analyses: Analysis[];
  update: (patch: Partial<Scenario>) => void;
};
