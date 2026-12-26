import { afterEach, expect, it, vi } from "vitest";
import { airportDemo } from "@/demo";
import { readWorkspace, STORAGE_KEY } from "@/storage";

function mockStorage(raw: string | null) {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: () => raw, setItem });

  return { setItem };
}

afterEach(() => vi.unstubAllGlobals());

it("normalizes legacy draft and saved entries without rewriting device storage", () => {
  const scenario = airportDemo();
  delete scenario.linkedDelays;

  for (const plan of scenario.plans) {
    for (const step of plan.steps) {
      delete step.finishByLocal;
    }
  }

  const storage = mockStorage(JSON.stringify({ draft: scenario, saved: [scenario] }));
  const workspace = readWorkspace();
  expect(workspace.warning).toBe("");
  expect(workspace.draft.linkedDelays).toBe(0);
  expect(workspace.saved).toHaveLength(1);
  expect(workspace.saved[0]).toEqual(workspace.draft);
  expect(workspace.saved[0].plans[0].steps[0].finishByLocal).toBe("");
  expect(storage.setItem).not.toHaveBeenCalled();
});

it.each([
  ["invalid draft", { draft: { ...airportDemo(), name: "" }, saved: [airportDemo()] }],
  ["over capacity", { draft: airportDemo(), saved: Array.from({ length: 21 }, airportDemo) }],
])("preserves an unreadable workspace and opens the fallback: %s", (_label, input) => {
  const storage = mockStorage(JSON.stringify(input));
  const workspace = readWorkspace();
  expect(workspace.warning).toContain("has not been erased");
  expect(workspace.draft.name).toBe("Morning at the airport");
  expect(workspace.saved).toEqual([]);
  expect(storage.setItem).not.toHaveBeenCalled();
});

it("does not overwrite storage with an incomplete editor draft", async () => {
  const storage = mockStorage("retained");
  const scenario = airportDemo();
  scenario.plans = [];
  expect(await readWorkspace().persist(scenario, [])).toBe("incomplete");
  expect(storage.setItem).not.toHaveBeenCalled();
});

it("accepts 20 saved scenarios and preserves extension data", () => {
  const scenario = { ...airportDemo(), extension: { note: "retained" } };

  const storage = mockStorage(
    JSON.stringify({ draft: scenario, saved: Array.from({ length: 20 }, () => scenario) }),
  );

  const workspace = readWorkspace();
  expect(workspace.warning).toBe("");
  expect(workspace.saved).toHaveLength(20);
  expect(workspace.draft).toMatchObject({ extension: { note: "retained" } });
  expect(workspace.saved[19]).toMatchObject({ extension: { note: "retained" } });
  expect(storage.setItem).not.toHaveBeenCalled();
});

it("rejects a malformed later saved entry without partially loading or overwriting storage", () => {
  const scenario = airportDemo();
  const malformed = { ...scenario, confidence: "0.9" };
  const storage = mockStorage(JSON.stringify({ draft: scenario, saved: [scenario, malformed] }));
  const workspace = readWorkspace();
  expect(workspace.warning).toContain("has not been erased");
  expect(workspace.saved).toEqual([]);
  expect(storage.setItem).not.toHaveBeenCalled();
});

it("retains incomplete date text in a structurally valid editor draft", async () => {
  const scenario = { ...airportDemo(), arrivalLocal: "incomplete date" };
  const storage = mockStorage(null);
  expect(await readWorkspace().persist(scenario, [])).toBe("saved");
  expect(storage.setItem).toHaveBeenCalledWith(
    STORAGE_KEY,
    JSON.stringify({ draft: scenario, saved: [] }),
  );
});

it.each(["malformed", "over capacity"])(
  "rejects a %s saved collection before replacing good bytes",
  async (kind) => {
    const storage = mockStorage("retained");
    const draft = airportDemo();

    const saved =
      kind === "malformed"
        ? [{ ...draft, confidence: NaN }]
        : Array.from({ length: 21 }, airportDemo);

    expect(await readWorkspace().persist(draft, saved)).toBe("incomplete");
    expect(storage.setItem).not.toHaveBeenCalled();
  },
);

it("keeps local workspace saves independent of the portable export byte limit", async () => {
  const storage = mockStorage(null);
  const draft = { ...airportDemo(), extension: "😀".repeat(130_000) };
  expect(await readWorkspace().persist(draft, [draft])).toBe("saved");
  expect(storage.setItem).toHaveBeenCalledWith(
    STORAGE_KEY,
    JSON.stringify({ draft, saved: [draft] }),
  );
});

it("serializes competing saves and lets only the winning workspace keep writing", async () => {
  let raw: string | null = null;
  vi.stubGlobal("localStorage", {
    getItem: () => raw,
    setItem: (_key: string, value: string) => {
      raw = value;
    },
  });
  const first = readWorkspace();
  const second = readWorkspace();
  const trip = { ...first.draft, name: "First trip" };
  const stale = { ...second.draft, name: "Second trip" };

  expect(await Promise.all([first.persist(trip, [trip]), second.persist(stale, [stale])])).toEqual([
    "saved",
    "conflict",
  ]);
  expect(readWorkspace().saved).toEqual([trip]);
  expect(await first.persist(trip, [])).toBe("saved");
  expect(await second.persist(stale, [stale])).toBe("conflict");
  expect(readWorkspace().saved).toEqual([]);
});

it("refuses a retry when another tab repaired unreadable storage", async () => {
  const { setItem } = mockStorage("{bad");
  const stale = readWorkspace();
  const repaired = airportDemo();
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify({ draft: repaired, saved: [repaired] }),
    setItem,
  });

  expect(await stale.persist(stale.draft, [])).toBe("conflict");
  expect(setItem).not.toHaveBeenCalled();
});
