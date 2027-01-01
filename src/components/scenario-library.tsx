import { z } from "zod";
import { ArrowRight, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { airportDemo, appointmentDemo } from "../demo";
import { errorMessage, LIMITS, uid } from "../model";
import type { Scenario } from "../model";
import { parseScenarioFile } from "../validation";
import { reuseScenario } from "../reuse";
import { Field } from "./field";
import Dialog from "./dialog";

export default function ScenarioLibrary({
  open,
  onClose,
  saved,
  load,
  onDelete,
  setNotice,
  toast,
}: ScenarioLibraryProps) {
  const [source, setSource] = useState<Scenario>();
  const [reuseError, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function importFile(input: HTMLInputElement) {
    const file = input.files?.[0];

    if (!file) {
      return;
    }

    try {
      if (file.size > LIMITS.fileSize) {
        throw new Error("Choose a scenario file under 500 KB.");
      }

      const imported = parseScenarioFile(await file.text());
      load({ ...imported, id: uid() });
      setNotice("Scenario imported. Save it to keep a named copy on this device.");
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      input.value = "";
    }
  }

  if (open && source) {
    return (
      <Dialog title="Reuse journey" onClose={() => setSource(undefined)}>
        <p className="dialog-description">
          Copy “{source.name}” with the same local times, durations, buffers, coverage and
          assumptions. Check the shifted cutoffs and confirm or replace each transit schedule. The
          saved original stays unchanged.
        </p>
        <form
          className="reuse-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);

            try {
              const copy = reuseScenario(
                source,
                z.iso.date().parse(data.get("date")),
                z.string().trim().min(1).parse(data.get("zone")),
              );

              setSource(undefined);
              load(copy);
            } catch (cause) {
              setError(errorMessage(cause));
            }
          }}
        >
          <Field label="New arrival date">
            <input type="date" name="date" required />
          </Field>
          <Field label="New time zone">
            <input
              name="zone"
              list="zones"
              defaultValue={source.timeZone}
              maxLength={LIMITS.name}
              required
            />
          </Field>
          {reuseError && <p role="alert">{reuseError}</p>}
          <button type="submit" className="button save-button">
            Create copy
          </button>
        </form>
        {toast}
      </Dialog>
    );
  }

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        aria-label="Import scenario file"
        className="sr-only"
        onChange={(e) => {
          importFile(e.currentTarget).catch((error) => setNotice(errorMessage(error)));
        }}
      />
      {open && (
        <Dialog title="Your scenarios" onClose={onClose}>
          <p className="dialog-description">
            Saved here, on this device. Export a file to take a scenario with you.
          </p>
          <button
            type="button"
            className="button import-button"
            onClick={() => fileInput.current?.click()}
          >
            <Upload size={16} />
            Import scenario file
          </button>
          <div className="library-section">
            <h3>Start from a demo</h3>
            <button
              type="button"
              className="library-row"
              onClick={() => load({ ...airportDemo(), id: uid() })}
            >
              <span>
                <strong>Morning at the airport</strong>
                <small>Synthetic Seattle-airport style · rail or drive</small>
              </span>
              <ArrowRight size={18} />
            </button>
            <button
              type="button"
              className="library-row"
              onClick={() => load({ ...appointmentDemo(), id: uid() })}
            >
              <span>
                <strong>Across town, on time</strong>
                <small>Synthetic appointment · walk or drive</small>
              </span>
              <ArrowRight size={18} />
            </button>
          </div>
          <div className="library-section">
            <h3>
              Saved scenarios{" "}
              <span>
                {saved.length} / {LIMITS.saved}
              </span>
            </h3>
            {saved.length === 0 ? (
              <p className="empty-state">
                Your first saved scenario will appear here. Edit the demo, then select Save
                scenario.
              </p>
            ) : (
              saved.map((s) => (
                <div key={s.id} className="saved-row">
                  <button type="button" className="library-row" onClick={() => load(s)}>
                    <span>
                      <strong>{s.name}</strong>
                      <small>
                        {s.arrivalLocal.replace("T", " · ")} · {s.plans.length} plans
                      </small>
                    </span>
                    <ArrowRight size={18} />
                  </button>
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setError("");
                      setSource(s);
                    }}
                  >
                    Reuse
                  </button>
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label={`Delete saved ${s.name}`}
                    onClick={() => onDelete(s.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            )}
          </div>
          {toast}
        </Dialog>
      )}
    </>
  );
}

type ScenarioLibraryProps = {
  open: boolean;
  onClose: () => void;
  saved: Scenario[];
  load: (scenario: Scenario) => void;
  onDelete: (id: string) => void;
  setNotice: (message: string) => void;
  toast: ReactNode;
};
