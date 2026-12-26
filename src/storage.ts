import { z } from "zod";
import { airportDemo } from "./demo";
import { LIMITS } from "./model";
import type { Scenario } from "./model";
import { normalizeScenario, scenarioSchema, validateScenario } from "./validation";

export const STORAGE_KEY = "leavewell.v1";

export interface Workspace {
  draft: Scenario;
  saved: Scenario[];
  warning: string;
  empty: boolean;
  persist: (draft: Scenario, saved: Scenario[]) => Promise<"saved" | "incomplete" | "conflict">;
}

const workspaceSchema = z.object({
  draft: scenarioSchema,
  saved: z.array(scenarioSchema).max(LIMITS.saved),
});

export function readWorkspace(): Workspace {
  let raw: string | null = null;

  // Each open workspace owns its last observed bytes. Check and replace them
  // under one origin-wide lock, including explicit saves, retries and deletes.
  const persist: Workspace["persist"] = async (draft, saved) => {
    const outcome = await navigator.locks.request(STORAGE_KEY, () => {
      if (localStorage.getItem(STORAGE_KEY) !== raw) {
        return "conflict";
      }

      if (!canPersist(draft, saved)) {
        return "incomplete";
      }

      const next = JSON.stringify({ draft, saved });
      localStorage.setItem(STORAGE_KEY, next);
      raw = next;

      return "saved";
    });

    return outcome;
  };

  const fallback = { draft: airportDemo(), saved: [], warning: "", empty: true, persist };

  try {
    raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return fallback;
    }

    const data: unknown = JSON.parse(raw);

    const workspace = workspaceSchema.parse(data);

    return {
      draft: normalizeScenario(workspace.draft),
      saved: workspace.saved.map((scenario) => normalizeScenario(scenario)),
      warning: "",
      empty: false,
      persist,
    };
  } catch {
    return {
      ...fallback,
      empty: false,
      warning:
        "Device storage could not be read. The demo is open; your existing storage has not been erased. Export your work as a backup.",
    };
  }
}

function canPersist(draft: Scenario, saved: Scenario[]): boolean {
  try {
    validateScenario(draft);

    if (!workspaceSchema.safeParse({ draft, saved }).success) {
      return false;
    }
  } catch {
    return false;
  } // Never overwrite a valid stored draft with an incomplete editor value.

  return true;
}
