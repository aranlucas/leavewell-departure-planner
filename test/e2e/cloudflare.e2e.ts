import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { z } from "zod";

const run = promisify(execFile);
const assetsDir = ".cloudflare/output/v1/workers/default/assets";

const workerSchema = z.object({
  name: z.string(),
  assets: z.object({ notFoundHandling: z.string() }),
});

// `cf deploy --dry-run` builds the upload and sends no API requests.
test("cf dry-run packages dist as an SPA assets Worker with headers and a valid precache", async ({
  browserName: _browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one packaging run is enough");

  await run("pnpm", ["exec", "cf", "deploy", "./dist", "--dry-run"], { timeout: 120_000 });

  const worker = workerSchema.parse(
    JSON.parse(await readFile(".cloudflare/output/v1/workers/default/worker.config.json", "utf8")),
  );

  expect(worker.name).toBe("leavewell");
  expect(worker.assets.notFoundHandling).toBe("single-page-application");

  const headers = await readFile(`${assetsDir}/_headers`, "utf8");

  expect(headers).toContain("Content-Security-Policy:");
  expect(headers).toContain("/sw.js\n  Cache-Control: no-cache");

  // Every file the service worker precaches must be in the uploaded assets.
  const sw = await readFile(`${assetsDir}/sw.js`, "utf8");
  const precached = [...sw.matchAll(/url:\s*"([^"]+)"/g)].map((match) => match[1] ?? "");

  expect(precached.length).toBeGreaterThan(3);

  await Promise.all(
    precached.map((url) => expect(stat(`${assetsDir}/${url}`), url).resolves.toBeTruthy()),
  );
});
