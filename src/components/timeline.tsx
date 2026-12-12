import { ArrowRight, Flag, TrainFront } from "lucide-react";
import type { Analysis, ForwardResult } from "../engine";
import { journeySummary } from "../engine";
import { MINUTE, connectionTimeLabel, localDate, timeLabel } from "../time";
import type { Scenario } from "../model";
import type { PreparedPlan } from "../prepare";
import { stepKindPresentation } from "../step-kinds";

function arrivalNote(trip: ForwardResult, plan: PreparedPlan, finalBuffer: number) {
  if (trip.missedCutoffs.length > 0) {
    return "A step finish-by cutoff is missed, even if the final arrival fits. Try leaving earlier.";
  }

  if (!Number.isFinite(trip.arrival)) {
    return "Try leaving earlier or adding a later departure.";
  }

  if (trip.arrival > plan.arrival) {
    return `${Math.ceil((trip.arrival - plan.arrival) / MINUTE)} min after the hard deadline`;
  }

  const remaining = Math.floor((plan.arrival - trip.arrival) / MINUTE);

  const bufferNote =
    trip.arrival > plan.deadline
      ? "reserved arrival buffer is not met"
      : `${finalBuffer} min reserved arrival buffer`;

  return `${remaining} min before the hard deadline · ${bufferNote}`;
}

export default function Timeline({ analysis, scenario, leave }: TimelineProps) {
  if (!analysis.prepared || leave === null) {
    return null;
  }

  const p = analysis.prepared;

  const summary = journeySummary(analysis, leave);

  if (!summary) {
    return null;
  }

  const { trip, connections, checkpoints } = summary;
  const missedCutoffs = new Set(trip.missedCutoffs);
  const risksByStep = new Map(connections.map((risk) => [risk.id, risk]));

  const checkpointMissByStep = new Map(
    checkpoints.map((checkpoint) => [checkpoint.id, checkpoint.miss]),
  );

  const departureDate = localDate(leave, scenario.timeZone);

  return (
    <section className="timeline-section" aria-labelledby="timeline-title">
      <div className="section-heading">
        <div>
          <h2 id="timeline-title">Your journey, at a glance</h2>
          <p>Typical durations from your chosen departure.</p>
        </div>
        <span className="subtle-label">
          All times · {scenario.timeZone.split("/").pop()?.replaceAll("_", " ")}
        </span>
      </div>
      <div className="timeline-start">
        <span className="timeline-dot" />
        <strong>Leave at {timeLabel(leave, scenario.timeZone)}</strong>
        <span>{timeLabel(leave, scenario.timeZone, true)}</span>
      </div>
      <ol className="timeline-list">
        {trip.rows.map((row) => {
          const { icon: Icon } = stepKindPresentation[row.step.kind];
          const risk = risksByStep.get(row.step.id);
          const missedCutoff = missedCutoffs.has(row.step.id);

          const startDate = Number.isFinite(row.start)
            ? localDate(row.start, scenario.timeZone)
            : null;

          return (
            <li key={row.step.id}>
              <span className={`timeline-marker ${row.step.kind}`}>
                <Icon size={16} />
              </span>
              <div className="timeline-content">
                <div className="timeline-row">
                  <strong>{row.step.label}</strong>
                  <span>
                    {timeLabel(row.start, scenario.timeZone)} <ArrowRight size={12} />{" "}
                    {timeLabel(row.end, scenario.timeZone)}
                  </span>
                </div>
                <div className="timeline-detail">
                  {row.step.mode} min typical
                  {row.step.buffer ? ` + ${row.step.buffer} min buffer` : ""}
                  {startDate && startDate !== departureDate ? ` · ${startDate}` : ""}
                </div>
                {risk && (
                  <div className="connection-note">
                    <TrainFront size={15} />
                    <div>
                      <strong>
                        Ready by {connectionTimeLabel(risk.cutoff, scenario.timeZone)} to catch{" "}
                        {connectionTimeLabel(row.departure, scenario.timeZone)}
                      </strong>
                      <span>
                        {Math.round(row.wait)} min waiting / boarding ·{" "}
                        {Math.round(risk.miss * 100)}% of model runs miss this cutoff
                        {risk.next
                          ? ` · next: ${connectionTimeLabel(risk.next, scenario.timeZone)}`
                          : " · no later departure listed"}
                      </span>
                    </div>
                  </div>
                )}
                {row.finishBy !== null && (
                  <div className={`checkpoint-note ${missedCutoff ? "missed" : ""}`}>
                    <Flag size={15} />
                    <div>
                      <strong>
                        Finish by {timeLabel(row.finishBy, scenario.timeZone)} ·{" "}
                        {localDate(row.finishBy, scenario.timeZone)}
                      </strong>
                      <span>
                        {missedCutoff
                          ? "Typical trip misses this cutoff"
                          : `Typical completion: ${timeLabel(row.completed, scenario.timeZone)}`}{" "}
                        · {Math.round((checkpointMissByStep.get(row.step.id) ?? 0) * 100)}% of model
                        runs miss this cutoff
                      </span>
                    </div>
                  </div>
                )}
                {row.departure === Infinity && (
                  <div className="inline-error">
                    No listed departure remains after you reach this connection.
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div
        className={`arrival-line ${trip.arrival > p.deadline || trip.missedCutoffs.length > 0 ? "late" : ""}`}
      >
        <Flag size={18} />
        <div>
          <strong>
            {Number.isFinite(trip.arrival)
              ? `${timeLabel(trip.arrival, scenario.timeZone)} · arrive`
              : "This connection is missed"}
          </strong>
          <span>{arrivalNote(trip, p, scenario.finalBuffer)}</span>
        </div>
      </div>
    </section>
  );
}

type TimelineProps = {
  analysis: Analysis;
  scenario: Scenario;
  leave: number | null;
};
