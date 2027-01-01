import { test, expect } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { airportDemo } from "@/demo";
import { exportScenario, parseScenarioFile } from "@/validation";
import type { Page } from "@playwright/test";

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on("pageerror", (e) => list.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") {
      list.push(m.text());
    }
  });
  await page.goto("/");
  await expect(page.getByTestId("recommendation")).not.toHaveText("—");
});

test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

async function expandSettings(page: Page) {
  await page.getByText("Time settings & assumptions", { exact: true }).click();
}

async function resetDraft(page: Page) {
  await page.getByRole("button", { name: "Reset draft to demo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset draft", exact: true }).click();
}

test("page identity, meaningful screen, responsive layout and screenshot", async ({
  page,
}, info) => {
  await expect(page).toHaveTitle("Leavewell — a little room to breathe");
  await expect(page.getByRole("heading", { name: "On time. With room to breathe." })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Everything between here & there" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await mkdir(resolve("artifacts"), { recursive: true });
  await page.screenshot({
    path: resolve(`artifacts/leavewell-v2-${info.project.name}.png`),
    fullPage: true,
  });
  await page.screenshot({
    path: resolve(`artifacts/leavewell-v2-${info.project.name}-viewport.png`),
    fullPage: false,
  });
});

test("duration, arrival buffer and coverage target interactions update the result", async ({
  page,
}) => {
  const original = await page.getByTestId("recommendation").innerText();

  const step = page
    .locator(".step-editor")
    .filter({ has: page.getByRole("button", { name: /Security queue/ }) });

  await step.getByRole("button", { name: /Security queue/ }).click();
  await step.getByRole("spinbutton", { name: "Slowest", exact: true }).fill("80");
  await expect(page.getByTestId("recommendation")).not.toHaveText(original);
  await page.getByRole("spinbutton", { name: "Arrival buffer", exact: true }).fill("25");
  await expect(page.locator(".coverage-line")).toContainText("25 min arrival buffer");
  await page.getByLabel("Model coverage target").fill("95");
  await expect(page.getByText("95%", { exact: true }).first()).toBeVisible();
});

test("alternative plans, add, reorder and remove steps work", async ({ page }) => {
  await page.getByRole("button", { name: /Drive \+ park/ }).click();
  await expect(page.getByRole("button", { name: /Drive to the airport/ })).toBeVisible();
  await page.getByRole("button", { name: "Add alternative" }).click();
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Drive + park copy");
  await expect(page.locator(".add-step-row").getByRole("button")).toHaveText([
    "Walk",
    "Drive",
    "Transit",
    "Task",
  ]);
  await page.getByRole("button", { name: "Task", exact: true }).click();

  const step = page
    .locator(".step-editor")
    .filter({ has: page.getByRole("button", { name: /New step/ }) });

  await step.getByRole("button", { name: /New step/ }).click();
  await expect(step.getByLabel("Step type").getByRole("option")).toHaveText([
    "Walking",
    "Driving",
    "Scheduled transit",
    "Check-in / task",
  ]);
  await step.getByLabel("Step name", { exact: true }).fill("Pack documents");
  await page.getByRole("button", { name: "Move Pack documents up" }).click();
  await expect(page.locator(".step-toggle").nth(4)).toContainText("Pack documents");
  await page.getByRole("button", { name: "Remove step", exact: true }).click();
  await expect(page.getByRole("button", { name: /Pack documents/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove selected plan" }).click();
  await expect(page.getByRole("button", { name: /Drive \+ park copy/ })).toHaveCount(0);
});

test("what-if departure updates model risk, missed connection, and resets", async ({ page }) => {
  await page.getByLabel("Explore departure offset in minutes").fill("60");
  await expect(page.locator(".what-if-result")).toContainText("0% on time in model");
  await expect(page.locator(".arrival-line")).toHaveClass(/late/);
  await page.getByRole("button", { name: "Back to recommended departure" }).click();
  await expect(page.getByLabel("Explore departure offset in minutes")).toHaveValue("0");
  await expect(page.locator(".what-if-result")).not.toContainText("0% on time in model");
});

test("invalid duration and missing connections show errors and recover", async ({ page }, info) => {
  const step = page.locator(".step-editor").filter({
    has: page.getByRole("button", { name: /Train to the airport/ }),
  });

  await step.getByRole("button", { name: /Train to the airport/ }).click();
  await step.getByRole("spinbutton", { name: "Fastest", exact: true }).fill("90");
  await expect(page.getByRole("alert")).toContainText("fastest ≤ typical ≤ slowest");
  await step.getByRole("spinbutton", { name: "Fastest", exact: true }).fill("36");
  await step.getByLabel("Scheduled departures").fill("2026-10-03T09:00");
  await expect(page.getByRole("alert")).toContainText("cannot meet");
  await page.screenshot({
    path: resolve(`artifacts/leavewell-v2-impossible-${info.project.name}.png`),
    fullPage: true,
  });
  await step.getByLabel("Scheduled departures").fill(airportDemo().plans[0].steps[1].departures);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a cleared duration shows a dash in the step summary, not NaN", async ({ page }) => {
  const summary = page.getByRole("button", { name: /^Train to the airport/ });
  await summary.click();
  await page.getByRole("spinbutton", { name: "Fastest", exact: true }).fill("");
  await expect(summary).toContainText("—–44 range");
});

test("earliest departure constraint fails clearly and can be corrected", async ({ page }) => {
  await expandSettings(page);
  await page.getByLabel("Earliest allowed departure").fill("2026-10-03T08:00");
  await expect(page.getByRole("alert")).toContainText("earliest allowed departure is too late");
  await page.getByLabel("Earliest allowed departure").fill("2026-10-03T05:00");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("DST overlap requires an occurrence; gap rejects; overnight shows the previous day", async ({
  page,
}) => {
  await page.getByRole("button", { name: /Drive \+ park/ }).click();
  await expandSettings(page);
  await page.getByLabel("Earliest allowed departure").fill("");
  await page.getByLabel("Hard arrival deadline").fill("2026-11-01T01:30");
  await expect(page.getByRole("alert")).toContainText("occurs twice");
  await page.getByLabel("Repeated clock times (DST)").selectOption("later");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const arrival = page.locator(".arrival-line strong");
  await expect(arrival).toHaveText("1:46 AM UTC-07:00 · arrive");
  await page.getByLabel("Explore departure offset in minutes").fill("60");
  await expect(arrival).toHaveText("1:46 AM UTC-08:00 · arrive");
  await page.getByRole("button", { name: "Back to recommended departure" }).click();
  await page.getByLabel("Hard arrival deadline").fill("2026-03-08T02:30");
  await expect(page.getByRole("alert")).toContainText("does not exist");
  await page.getByLabel("Hard arrival deadline").fill("2026-10-03T00:30");
  await expect(page.locator(".departure-card>p")).toContainText("Oct 2");
  await expect(arrival).toHaveText("11:46 PM · arrive");
  await page.getByLabel("Explore departure offset in minutes").fill("30");
  await expect(arrival).toHaveText("12:16 AM (2026-10-03) · arrive");
});

test("draft and named scenario persist through reload and demo reset", async ({ page }) => {
  await page.getByLabel("Scenario name", { exact: true }).fill("My test trip");
  await page.getByRole("button", { name: "Save scenario", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("saved on this device");
  const before = await page.getByTestId("recommendation").innerText();
  await page.reload();
  await expect(page.getByLabel("Scenario name", { exact: true })).toHaveValue("My test trip");
  await expect(page.getByTestId("recommendation")).toHaveText(before);
  await resetDraft(page);
  await expect(page.getByLabel("Scenario name", { exact: true })).toHaveValue(
    "Morning at the airport",
  );
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();
  await page.getByRole("button", { name: /^My test trip/ }).click();
  await expect(page.getByLabel("Scenario name", { exact: true })).toHaveValue("My test trip");
});

test("saving after a demo reset adds a scenario instead of replacing the saved one", async ({
  page,
}) => {
  const name = page.getByLabel("Scenario name", { exact: true });
  await name.fill("First trip");
  await page.getByRole("button", { name: "Save scenario", exact: true }).click();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await resetDraft(page);
  await name.fill("Second trip");
  await page.getByRole("button", { name: "Save scenario", exact: true }).click();
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();

  await expect(page.locator(".saved-row strong")).toHaveText(["First trip", "Second trip"]);
});

test("portable export downloads inputs, invalid import rejects, valid import recovers", async ({
  page,
}, info) => {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/leavewell.*\.json/);
  await file.saveAs(resolve(`artifacts/exported-scenario-v2-${info.project.name}.json`));
  await page.getByLabel("Import scenario file", { exact: true }).setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{bad"),
  });
  await expect(page.getByRole("status")).toContainText("not valid JSON");
  const s = airportDemo();
  s.name = "Imported portable trip";
  await page.getByLabel("Import scenario file", { exact: true }).setInputFiles({
    name: "trip.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportScenario(s)),
  });
  await expect(page.getByLabel("Scenario name", { exact: true })).toHaveValue(s.name);
});

test("a failed import explains itself in front of the open library", async ({ page }) => {
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("dialog").getByRole("button", { name: "Import scenario file" }).click();
  await (
    await chooser
  ).setFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{bad"),
  });
  await expect(page.getByRole("status")).toContainText("not valid JSON");
  // The click fails if the modal library covers the message.
  await page.getByRole("button", { name: "Dismiss notification" }).click({ timeout: 5000 });
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Your scenarios" })).toBeVisible();
});

test("a timestamp typed as the time zone shows an error, survives reload and recovers", async ({
  page,
}) => {
  await page.getByLabel("Time zone", { exact: true }).fill("2026-10-03T08:30-07:00");
  await expect(page.getByRole("alert")).toContainText("not a valid IANA time zone");
  await page.reload();
  await page.getByLabel("Time zone", { exact: true }).fill("America/Los_Angeles");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("recommendation")).not.toHaveText("—");
});

test("offline production shell reloads, editing and persistence work without network", async ({
  page,
  context,
}) => {
  await expect(page.getByText("Available offline · inputs stay on this device")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "On time. With room to breathe." })).toBeVisible();
  await page.getByLabel("Scenario name", { exact: true }).fill("Offline trip");
  await page.getByRole("spinbutton", { name: "Arrival buffer", exact: true }).fill("12");
  await page.getByRole("button", { name: "Save scenario", exact: true }).click();
  await page.reload();
  await expect(page.getByLabel("Scenario name", { exact: true })).toHaveValue("Offline trip");
  await expect(page.getByRole("spinbutton", { name: "Arrival buffer", exact: true })).toHaveValue(
    "12",
  );
  await expect(page.getByText("Offline · all calculations stay on this device")).toBeVisible();
  await context.setOffline(false);
});

test("an unavailable shell asset prevents worker activation", async ({ browser }) => {
  const context = await browser.newContext();

  try {
    await context.route("**/icon.svg", async (route) => {
      await route.fulfill({ status: 503, body: "Shell asset unavailable" });
    });

    const probe = await context.newPage();
    await probe.goto("http://127.0.0.1:4310/healthz");

    const result = await probe.evaluate(async () => {
      const registration = await navigator.serviceWorker.register("/sw.js");
      const installing = registration.installing;

      if (!installing) {
        throw new Error("Expected a new worker installation");
      }

      await new Promise<void>((_resolve) => {
        installing.addEventListener("statechange", () => {
          if (installing.state === "redundant") {
            _resolve();
          }
        });
      });

      return {
        active: Boolean(registration.active),
        controlled: Boolean(navigator.serviceWorker.controller),
      };
    });

    expect(result).toEqual({ active: false, controlled: false });
  } finally {
    await context.close();
  }
});

test("storage failure warns, preserves in-memory work, exports and retries", async ({ page }) => {
  await page.evaluate(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
  });
  await page.getByLabel("Scenario name", { exact: true }).fill("Still in memory");
  await expect(page.getByRole("alert")).toContainText("changes are in memory");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export/ }).click();
  expect((await download).suggestedFilename()).toContain("still-in-memory");
  await page.getByRole("button", { name: "Retry device saving" }).click();
  await expect(page.getByRole("status")).toContainText("still unavailable");
});

test("corrupt stored draft is preserved until an explicit retry and dialogs support keyboard", async ({
  page,
}) => {
  await page.evaluate(() => localStorage.setItem("leavewell.v1", "{bad"));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("has not been erased");
  expect(await page.evaluate(() => localStorage.getItem("leavewell.v1"))).toBe("{bad");
  await page.getByRole("button", { name: "Retry device saving" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Scenarios", exact: true })).toBeFocused();
});

test("the scenario library dismisses on a backdrop click and returns focus to its opener", async ({
  page,
}) => {
  const opener = page.getByRole("button", { name: "Scenarios", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Your scenarios" });
  await dialog.getByRole("heading", { name: "Your scenarios" }).click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("missing the final listed connection stays readable and never crashes the timeline", async ({
  page,
}) => {
  const step = page.locator(".step-editor").filter({
    has: page.getByRole("button", { name: /Train to the airport/ }),
  });

  await step.getByRole("button", { name: /Train to the airport/ }).click();
  await step.getByLabel("Scheduled departures").fill("2026-10-03T06:12");
  await expect(page.getByTestId("recommendation")).not.toHaveText("—");
  await page.getByLabel("Explore departure offset in minutes").fill("60");
  await expect(
    page.getByText("No listed departure remains after you reach this connection."),
  ).toBeVisible();
  await expect(page.getByText("This connection is missed", { exact: true })).toBeVisible();
});

test("checkpoint cutoff moves departure, highlights missed completion, survives export and reload", async ({
  page,
}, info) => {
  await page.getByRole("button", { name: /Drive \+ park/ }).click();
  const original = await page.getByTestId("recommendation").innerText();

  const step = page
    .locator(".step-editor")
    .filter({ has: page.getByRole("button", { name: /Bag drop & check-in/ }) });

  await step.getByRole("button", { name: /Bag drop & check-in/ }).click();
  await step.getByLabel("Finish this step by", { exact: true }).fill("2026-10-03T07:00");
  await expect(page.getByTestId("recommendation")).not.toHaveText(original);
  await expect(page.locator(".checkpoint-note")).toContainText("Finish by 7:00 AM");
  await page.getByLabel("Explore departure offset in minutes").fill("60");
  await expect(page.locator(".checkpoint-note")).toHaveClass(/missed/);
  await expect(page.locator(".arrival-line")).toContainText("step finish-by cutoff is missed");
  await page.getByRole("button", { name: "Back to recommended departure" }).click();
  await expandSettings(page);
  await page.getByLabel("Linked-delay stress test").fill("70");
  await expect(page.locator(".assumptions")).toContainText(
    "70% of runs share a duration percentile",
  );
  await page.screenshot({
    path: resolve(`artifacts/leavewell-v2-checkpoints-${info.project.name}.png`),
    fullPage: true,
  });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export/ }).click();
  await (await download).saveAs(resolve(`artifacts/checkpoint-scenario-${info.project.name}.json`));
  await page.reload();
  await expandSettings(page);
  await expect(page.getByLabel("Linked-delay stress test")).toHaveValue("70");
  await expect(page.locator(".checkpoint-note")).toContainText("Finish by 7:00 AM");
});

test("checkpoint DST errors recover and legacy files migrate with unchanged departure", async ({
  page,
}) => {
  await page.getByRole("button", { name: /Drive \+ park/ }).click();

  const step = page
    .locator(".step-editor")
    .filter({ has: page.getByRole("button", { name: /Bag drop & check-in/ }) });

  await step.getByRole("button", { name: /Bag drop & check-in/ }).click();
  await step.getByLabel("Finish this step by", { exact: true }).fill("2026-03-08T02:30");
  await expect(page.getByRole("alert")).toContainText("does not exist");
  await step.getByLabel("Finish this step by", { exact: true }).fill("");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const legacy = airportDemo();
  delete legacy.linkedDelays;

  for (const p of legacy.plans) {
    for (const savedStep of p.steps) {
      delete savedStep.finishByLocal;
    }
  }

  await page.getByLabel("Import scenario file", { exact: true }).setInputFiles({
    name: "old-v1.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "leavewell", version: 1, scenario: legacy })),
  });
  await expect(page.getByLabel("Scenario name", { exact: true })).toHaveValue(legacy.name);
  await expandSettings(page);
  await expect(page.getByLabel("Linked-delay stress test")).toHaveValue("0");
  await expect(page.locator(".checkpoint-note")).toHaveCount(0);
  await expect(page.getByTestId("recommendation")).not.toHaveText("—");
});

test("new assumptions edit, save and reload while network is disabled", async ({
  page,
  context,
}) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await expandSettings(page);
  await page.getByLabel("Linked-delay stress test").fill("100");
  await page.getByRole("button", { name: /Drive \+ park/ }).click();

  const step = page
    .locator(".step-editor")
    .filter({ has: page.getByRole("button", { name: /Bag drop & check-in/ }) });

  await step.getByRole("button", { name: /Bag drop & check-in/ }).click();
  await step.getByLabel("Finish this step by", { exact: true }).fill("2026-10-03T07:15-07:00");
  await page.getByRole("button", { name: "Save scenario", exact: true }).click();
  await page.reload();
  await expandSettings(page);
  await expect(page.getByLabel("Linked-delay stress test")).toHaveValue("100");
  await expect(page.locator(".checkpoint-note")).toContainText("Finish by 7:15 AM");
  await expect(page.getByText("Offline · all calculations stay on this device")).toBeVisible();
  await context.setOffline(false);
});

test("existing device workspace migrates without losing named scenarios or changing departure", async ({
  page,
}) => {
  const before = await page.getByTestId("recommendation").innerText();
  const legacy = airportDemo();
  legacy.name = "Legacy saved trip";
  delete legacy.linkedDelays;

  for (const p of legacy.plans) {
    for (const savedStep of p.steps) {
      delete savedStep.finishByLocal;
    }
  }

  const original = JSON.stringify({ draft: legacy, saved: [legacy] });
  await page.evaluate((raw) => localStorage.setItem("leavewell.v1", raw), original);
  await page.reload();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("recommendation")).toHaveText(before);
  await expandSettings(page);
  await expect(page.getByLabel("Linked-delay stress test")).toHaveValue("0");
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: /^Legacy saved trip/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("leavewell.v1"))).toBe(original);
});

test("offset-bearing imported constraints remain visible and editable", async ({ page }) => {
  const scenario = airportDemo();
  scenario.arrivalLocal = "2026-10-03T08:30-07:00";
  scenario.earliestLocal = "2026-10-03T04:00-07:00";
  await page.getByLabel("Import scenario file", { exact: true }).setInputFiles({
    name: "offset.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportScenario(scenario)),
  });
  const arrival = page.getByLabel("Hard arrival deadline", { exact: true });
  await expect(arrival).toHaveValue(scenario.arrivalLocal);
  await arrival.selectText();
  await arrival.press("ArrowRight");
  await arrival.press("Backspace");
  await expect(arrival).toHaveValue("2026-10-03T08:30-07:0");
  await arrival.fill(scenario.arrivalLocal);
  await expandSettings(page);
  await expect(page.getByLabel("Earliest allowed departure", { exact: true })).toHaveValue(
    scenario.earliestLocal,
  );
  await arrival.fill("2026-10-03T09:00-07:00");
  await page.reload();
  await expect(arrival).toHaveValue("2026-10-03T09:00-07:00");
});

test("what-if arrival inside the reserved buffer reports that buffer unmet", async ({ page }) => {
  const scenario = airportDemo();
  const plan = scenario.plans[0];
  scenario.plans = [plan];
  scenario.activePlanId = plan.id;
  scenario.finalBuffer = 15;
  scenario.arrivalLocal = "2026-10-03T08:00";
  plan.steps = [{ ...plan.steps[0], kind: "task", min: 10, mode: 10, max: 10, buffer: 0 }];
  await page.getByLabel("Import scenario file", { exact: true }).setInputFiles({
    name: "buffer.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportScenario(scenario)),
  });
  await expect(page.getByTestId("recommendation")).toHaveText("7:35 AM");
  await page.getByLabel("Explore departure offset in minutes").fill("10");
  await expect(page.locator(".arrival-line")).toContainText(
    "5 min before the hard deadline · reserved arrival buffer is not met",
  );
});

// Saves take an origin-wide Web Lock, so a reload right after an edit can beat the write.
// Wait until no lock is held or queued before reloading.
async function flushWrites(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { held = [], pending = [] } = await navigator.locks.query();

        return held.length + pending.length;
      }),
    )
    .toBe(0);
}

test("deleting with an incomplete draft does not claim durable success", async ({ page }) => {
  await page.getByRole("button", { name: "Save scenario", exact: true }).click();
  await page.getByLabel("Scenario name", { exact: true }).fill("");
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete saved Morning at the airport", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Copy removed from this tab. Complete inputs",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByLabel("Scenario name", { exact: true }).fill("Recovered draft");
  await flushWrites(page);
  await page.reload();
  await page.getByRole("button", { name: "Scenarios", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Delete saved Morning at the airport", exact: true }),
  ).toHaveCount(0);
});

test("reuse a saved journey and confirm copied departures without changing the original", async ({
  page,
}) => {
  const library = page.getByRole("button", { name: "Scenarios", exact: true });
  const save = page.getByRole("button", { name: "Save scenario" });
  const result = page.getByTestId("recommendation");
  await save.click();
  await library.click();
  await page.getByRole("button", { name: "Reuse" }).click();
  await page.getByLabel("New arrival date").fill("2027-05-05");
  await page.getByLabel("New time zone").fill("Europe/Paris");
  await page.getByRole("button", { name: "Create copy" }).click();
  await expect(result).toHaveText("—");
  await flushWrites(page);
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("confirm or replace");
  await expect(page.getByLabel("Time zone", { exact: true })).toHaveValue("Europe/Paris");
  await page.getByRole("button", { name: /Train to the airport/ }).click();
  await expect(page.getByLabel("Scheduled departures")).toHaveValue(/^2027-05-05T05:42/);
  await page.getByRole("button", { name: "Confirm departures", exact: true }).click();
  await expect(result).not.toHaveText("—");
  await save.click();
  await library.click();
  await page.getByRole("button", { name: /Morning at the airport.*2026-10-03/ }).click();
  await expect(page.getByLabel("Hard arrival deadline")).toHaveValue("2026-10-03T08:30");
  await expect(page.getByLabel("Time zone", { exact: true })).toHaveValue("America/Los_Angeles");
  await expect(result).not.toHaveText("—");
});

for (const change of ["save after reset", "delete"] as const) {
  test(`a stale tab keeps its edits without undoing another tab's ${change}`, async ({
    page,
    context,
  }) => {
    const name = page.getByLabel("Scenario name", { exact: true });
    const save = page.getByRole("button", { name: "Save scenario" });
    await name.fill("First trip");
    await save.click();
    await expect(page.getByRole("status")).toContainText("Scenario saved");

    const other = await context.newPage();
    await other.goto("/");
    await expect(other.getByLabel("Scenario name", { exact: true })).toHaveValue("First trip");

    if (change === "save after reset") {
      await resetDraft(other);
      await other.getByLabel("Scenario name", { exact: true }).fill("Second trip");
      await other.getByRole("button", { name: "Save scenario" }).click();
      await expect(other.getByRole("status")).toContainText("Scenario saved");
    } else {
      await other.getByRole("button", { name: "Scenarios", exact: true }).click();
      await other.getByRole("button", { name: "Delete saved First trip" }).click();
      await expect(other.getByRole("status")).toContainText("Saved copy removed");
    }

    const stored = () => page.evaluate(() => localStorage.getItem("leavewell.v1"));
    const before = await stored();
    expect(JSON.parse(before ?? "null")).toMatchObject({
      saved: change === "delete" ? [] : [{ name: "First trip" }, { name: "Second trip" }],
    });

    if (change === "save after reset") {
      await save.click();
    } else {
      await name.fill("Local edit");
    }

    expect(await stored()).toBe(before);
    await expect(page.getByRole("alert")).toContainText("another tab");
    await expect(save).toBeDisabled();

    if (change === "save after reset") {
      await name.fill("Local edit");
    }

    await expect(name).toHaveValue("Local edit");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export/ }).click();
    const file = await download;
    expect(parseScenarioFile(await readFile(await file.path(), "utf8")).name).toBe("Local edit");
    expect(await stored()).toBe(before);
  });
}
