import { errorMessage, LIMITS, uid } from "./model";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, CornerUpRight, Download, HardDrive, Save } from "lucide-react";
import { airportDemo } from "./demo";
import { analyzePlans, SAMPLE_COUNT } from "./engine";
import type { Scenario } from "./model";
import { persistWorkspace, readWorkspace } from "./storage";
import { exportScenario, validateScenario } from "./validation";
import { MINUTE } from "./time";
import { Field } from "./components/field";
import ArrivalSettings from "./components/arrival-settings";
import PlanEditor from "./components/plan-editor";
import ScenarioLibrary from "./components/scenario-library";
import WorkspaceFooter from "./components/workspace-footer";
import Timeline from "./components/timeline";
import Result from "./components/result";
import Dialog from "./components/dialog";

function MethodNote() {
  return (
    <section className="method-note">
      <h2>A deadline is a chain, not a single trip.</h2>
      <p>
        Every step can use up your margin. Leavewell works backward from your hard deadline,
        subtracts buffers, and checks each listed connection. Adjust an assumption and watch the
        departure move.
      </p>
      <details>
        <summary>See the method & limits</summary>
        <p>
          The same seeded {SAMPLE_COUNT.toLocaleString()} triangular draws are used on every
          calculation. The recommendation is a lower-tail quantile of the latest feasible departure:
          at least your chosen percentage of sample runs still work when leaving at that minute. A
          forward simulation verifies the timeline. Earlier trains are allowed; only entered
          departures exist. Sensitivity freezes one duration at its mode with the other samples
          unchanged.
        </p>
        <p>
          Finite samples have error and inputs are assumptions. Linked durations are a stress test,
          not a calibrated disruption forecast. Enter any actual check-in close time as a step
          finish-by cutoff. All steps share one time zone; elapsed travel remains correct across
          midnight and DST. No live transit, flight, traffic, security, or booking information is
          supplied.
        </p>
        <p>
          <a
            href="https://tc39.es/proposal-temporal/docs/timezone.html"
            target="_blank"
            rel="noreferrer"
          >
            Temporal: time zones & ambiguity
          </a>{" "}
          ·{" "}
          <a
            href="https://www.bipm.org/en/committees/jc/jcgm/publications"
            target="_blank"
            rel="noreferrer"
          >
            JCGM: propagation of distributions
          </a>
        </p>
      </details>
    </section>
  );
}

export default function App() {
  const [initial] = useState(readWorkspace);
  const [scenario, setScenario] = useState(initial.draft);
  const [saved, setSaved] = useState(initial.saved);
  const [storageWarning, setStorageWarning] = useState(initial.warning);
  const [pauseSaving, setPauseSaving] = useState(!!initial.warning);
  const [persisted, setPersisted] = useState(true);
  const [library, setLibrary] = useState(false);
  const [reset, setReset] = useState(false);
  const [notice, setNotice] = useState("");
  const [offset, setOffset] = useState(0);

  const analyses = useMemo(() => analyzePlans(scenario), [scenario]);

  const active = scenario.plans.find((p) => p.id === scenario.activePlanId);

  if (!active) {
    throw new Error("The selected plan is missing.");
  }

  const analysis = analyses.find((p) => p.planId === active.id);

  if (!analysis) {
    throw new Error("The selected plan analysis is missing.");
  }

  const leave = analysis.recommendation === null ? null : analysis.recommendation + offset * MINUTE;

  const writeWorkspace = (draft: Scenario, copies: Scenario[]) => {
    try {
      const written = persistWorkspace(draft, copies);
      setPersisted(written);
      setStorageWarning("");

      return written ? "saved" : "incomplete";
    } catch {
      setStorageWarning(
        "Device storage is unavailable or full. Your changes are in memory. Export a scenario file, then retry saving.",
      );
      setPersisted(false);

      return "unavailable";
    }
  };

  useEffect(() => {
    if (!pauseSaving) {
      // oxlint-disable-next-line react/set-state-in-effect -- Report storage I/O outside render.
      writeWorkspace(scenario, saved);
    }
  }, [scenario, saved, pauseSaving]);
  useEffect(() => {
    if (!notice) {
      return;
    }

    const timer = setTimeout(() => setNotice(""), 8000);

    return () => clearTimeout(timer);
  }, [notice]);

  const update = (patch: Partial<Scenario>) => {
    setScenario((s) => ({ ...s, ...patch }));
    setOffset(0);
  };

  const load = (s: Scenario) => {
    setScenario(structuredClone(s));
    setOffset(0);
    setLibrary(false);
    setNotice(`Opened “${s.name}”.`);
  };

  const save = () => {
    try {
      validateScenario(scenario);

      if (analyses.some((a) => a.error)) {
        throw new Error("Resolve the highlighted model inputs before saving a named scenario.");
      }

      if (saved.length >= LIMITS.saved && !saved.some((s) => s.id === scenario.id)) {
        throw new Error("You have 20 saved scenarios. Export or remove one before saving another.");
      }

      const next = [...saved.filter((s) => s.id !== scenario.id), structuredClone(scenario)];

      setSaved(next);

      if (writeWorkspace(scenario, next) === "saved") {
        setPauseSaving(false);
        setNotice("Scenario saved on this device.");
      }
    } catch (error) {
      setNotice(errorMessage(error));
    }
  };

  const download = () => {
    try {
      const raw = exportScenario(scenario);

      if (analyses.some((a) => a.error)) {
        throw new Error("Resolve the model input errors before exporting a portable scenario.");
      }

      const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));

      const a = document.createElement("a");
      a.href = url;
      a.download = `leavewell-${
        scenario.name
          .toLowerCase()
          .replaceAll(/[^a-z0-9]+/g, "-")
          .replaceAll(/^-|-$/g, "") || "scenario"
      }.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Portable scenario exported. It includes your inputs, not personal location data.");
    } catch (error) {
      setNotice(errorMessage(error));
    }
  };

  const deleteSaved = (id: string) => {
    const next = saved.filter((x) => x.id !== id);
    setSaved(next);
    const outcome = pauseSaving ? "paused" : writeWorkspace(scenario, next);
    setNotice(
      outcome === "saved"
        ? "Saved copy removed. The current draft is unchanged."
        : "Copy removed from this tab. Complete inputs and restore device saving to keep this change after reload.",
    );
  };

  return (
    <>
      <a className="skip-link" href="#planner">
        Skip to planner
      </a>
      <header className="app-header">
        <a href="#planner" className="brand" aria-label="Leavewell home">
          <span>
            <CornerUpRight size={22} />
          </span>
          leavewell<span className="brand-dot">.</span>
        </a>
        <nav aria-label="Workspace">
          <button type="button" className="text-button" onClick={() => setLibrary(true)}>
            <BookOpen size={17} />
            <span>Scenarios</span>
          </button>
          <button type="button" className="button export-button" onClick={download}>
            <Download size={16} />
            Export<span className="desktop-word"> scenario</span>
          </button>
        </nav>
      </header>
      <main id="planner" className="app-main">
        <div className="intro">
          <div>
            <h1>
              On time.
              <br />
              <span>With room to breathe.</span>
            </h1>
            <p>
              Start with when you need to arrive.
              <br />
              Work backward through everything in between.
            </p>
          </div>
          <div className="intro-sketch" aria-hidden="true">
            <div className="sketch-line" />
            <span className="sketch-origin" />
            <span className="sketch-turn" />
            <span className="sketch-end">
              <ArrowRight size={20} />
            </span>
            <span className="sketch-label">a little margin goes a long way</span>
          </div>
        </div>
        <div className="workspace-heading">
          <div className="scenario-title">
            <Field label="Scenario name">
              <input
                className="title-input"
                maxLength={LIMITS.name}
                value={scenario.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </Field>
            <span className="draft-status">
              <HardDrive size={13} />
              {pauseSaving
                ? "Device saving paused"
                : persisted
                  ? "Draft saved on this device"
                  : "Complete fields to save draft"}
            </span>
          </div>
          <button type="button" className="button save-button" onClick={save}>
            <Save size={16} />
            Save scenario
          </button>
        </div>
        {storageWarning && (
          <div className="warning-banner" role="alert">
            <div>{storageWarning}</div>
            <button
              type="button"
              className="button"
              onClick={() => {
                setPauseSaving(false);

                if (writeWorkspace(scenario, saved) === "unavailable") {
                  setNotice("Device saving is still unavailable. Export a file for now.");
                }
              }}
            >
              Retry device saving
            </button>
          </div>
        )}
        <ArrivalSettings scenario={scenario} update={update} />
        <div className="planner-layout">
          <div className="journey-column">
            <PlanEditor scenario={scenario} active={active} analyses={analyses} update={update} />
            <Timeline analysis={analysis} scenario={scenario} leave={leave} />
            <MethodNote />
          </div>
          <Result analysis={analysis} scenario={scenario} offset={offset} setOffset={setOffset} />
        </div>
        <WorkspaceFooter onReset={() => setReset(true)} setNotice={setNotice} />
      </main>
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}
      <ScenarioLibrary
        open={library}
        onClose={() => setLibrary(false)}
        saved={saved}
        load={load}
        onDelete={deleteSaved}
        setNotice={setNotice}
      />
      {reset && (
        <Dialog title="Reset the current draft?" onClose={() => setReset(false)}>
          <p className="dialog-description">
            This replaces the draft with the airport demo. Your named saved scenarios stay
            available. Export first if you need a copy of unsaved changes.
          </p>
          <div className="dialog-actions">
            <button type="button" className="button" onClick={() => setReset(false)}>
              Keep editing
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                // A fresh ID, or saving this draft would replace a scenario saved from the first demo.
                load({ ...airportDemo(), id: uid() });
                setReset(false);
                setPauseSaving(false);
              }}
            >
              Reset draft
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
