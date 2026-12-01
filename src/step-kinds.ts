import { Car, Footprints, ListChecks, TrainFront, type LucideIcon } from "lucide-react";
import type { StepKind } from "./model";

type StepKindPresentation = { icon: LucideIcon; addLabel: string; name: string };

export const stepKindPresentation = {
  walk: { icon: Footprints, addLabel: "Walk", name: "Walking" },
  drive: { icon: Car, addLabel: "Drive", name: "Driving" },
  transit: { icon: TrainFront, addLabel: "Transit", name: "Scheduled transit" },
  task: { icon: ListChecks, addLabel: "Task", name: "Check-in / task" },
} satisfies Record<StepKind, StepKindPresentation>;
