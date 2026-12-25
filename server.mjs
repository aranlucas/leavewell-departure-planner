import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";

export const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
};

const root = resolve("dist");

const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".webmanifest", "application/manifest+json"],
]);

/** @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res */
async function serveRequest(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405);
    res.end();

    return;
  }

  let pathname;

  try {
    // A target such as "//" is not a valid URL.
    pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  } catch {
    res.writeHead(400);
    res.end();

    return;
  }

  if (pathname === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");

    return;
  }

  let path;

  try {
    path = resolve(root, "." + decodeURIComponent(pathname));
  } catch {
    res.writeHead(400);
    res.end();

    return;
  }

  if (path !== root && !path.startsWith(root + sep)) {
    res.writeHead(403);
    res.end();

    return;
  }

  try {
    let info;

    try {
      info = await stat(path);
    } catch {
      if (extname(path)) {
        res.writeHead(404);
        res.end("Not found");

        return;
      }

      path = resolve(root, "index.html");
      info = await stat(path);
    }

    if (info.isDirectory()) {
      path = resolve(path, "index.html");
      info = await stat(path);
    }

    res.writeHead(200, {
      "Content-Type": types.get(extname(path)) ?? "application/octet-stream",
      "Content-Length": info.size,
      "Cache-Control": path.startsWith(resolve(root, "assets") + sep)
        ? "public,max-age=31536000,immutable"
        : "no-cache",
      ...securityHeaders,
    });

    if (req.method === "HEAD") {
      res.end();
    } else {
      const stream = createReadStream(path);
      // Opening/reading can fail after stat; stream errors bypass async catch.
      stream.on("error", () => res.destroy());
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    }
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

if (import.meta.main) {
  http
    .createServer((req, res) => {
      serveRequest(req, res).catch((error) => {
        // oxlint-disable-next-line no-console -- Unexpected request failures must remain visible to the server operator.
        console.error("Leavewell request failed:", error);

        if (!res.headersSent) {
          res.writeHead(500);
        }

        res.end("Internal server error");
      });
    })
    .listen(
      Number(process.env.PORT) || 4310,
      process.env.HOST === undefined || process.env.HOST === "" ? "127.0.0.1" : process.env.HOST,
      () => {
        // oxlint-disable-next-line no-console -- The local preview server signals readiness to the operator.
        console.log("Leavewell is ready.");
      },
    );
}
