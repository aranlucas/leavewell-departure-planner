import { expect, test } from "@playwright/test";

test("Node responses and the Cloudflare build carry the same security headers", async ({
  request,
}) => {
  const page = await request.get("/");
  const worker = await request.get("/sw.js");
  // The Node server serves dist/ as-is, so it exposes the file Cloudflare reads.
  const cloudflare = await request.get("/_headers");
  expect(page.ok()).toBe(true);
  expect(worker.ok()).toBe(true);
  expect(cloudflare.ok()).toBe(true);

  const sent = page.headers();

  const pageHeaders = ["X-Content-Type-Options", "Referrer-Policy", "Content-Security-Policy"].map(
    (name) => {
      const value = sent[name.toLowerCase()];
      expect(value, name).toBeTruthy();

      return `  ${name}: ${value}`;
    },
  );

  expect(await cloudflare.text()).toBe(
    [
      "/*",
      ...pageHeaders,
      "/sw.js",
      `  Cache-Control: ${worker.headers()["cache-control"]}`,
      "",
    ].join("\n"),
  );
});

test("an asset URL that falls back to the app shell must revalidate", async ({ request }) => {
  const fallback = await request.get("/assets/missing");
  expect(fallback.status()).toBe(200);
  expect(fallback.headers()["content-type"]).toContain("text/html");
  expect(fallback.headers()["cache-control"]).toBe("no-cache");
});

test("a request target that is not a valid URL is the client's error", async ({
  request,
  baseURL,
}) => {
  expect((await request.get(`${baseURL ?? ""}//`)).status()).toBe(400);
});
