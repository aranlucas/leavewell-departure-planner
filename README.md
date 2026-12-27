# Leavewell

Enter a time you must arrive. Leavewell works backward through walks, drives, errands and scheduled connections, then shows which assumptions have the biggest effect on when to leave. Compare routes offline without sending your plans to a server.

All demo values are synthetic. There is no live flight, rail, traffic, security, booking, or personal data.

**Model coverage is not a calibrated forecast or a real-world guarantee.** Input bounds and schedules can be wrong; service cancellations, closures, and actual cutoffs are not inferred.

![A path connects a home, a bus and a waiting train at the station.](docs/images/cover.jpg)

## Run

Use the Node.js version in `.node-version` and the pnpm version pinned in `package.json`. No API keys, accounts, or backend database.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm start
```

Open **http://127.0.0.1:4310**. Wait for **Available offline**, then reload once while online before relying on the cached app. Offline caching works only in production builds.

`pnpm run dev` serves **https://leavewell.localhost** through [Portless](https://github.com/vercel-labs/portless); its first run may ask for `sudo` to bind port 443 and trust a local certificate.

## Check

```sh
pnpm exec playwright install chromium --only-shell # Add --with-deps on Linux
pnpm exec e2e-web install chromium
pnpm run check:ci
```

Keep port 4310 free.

## Data recovery

- If another tab changes the workspace, saving pauses in the older tab on its next write. Export your edits before reloading that tab. Device saving requires a browser with Web Locks on HTTPS or localhost.
- If device storage is unavailable or full, changes stay in memory. Export each scenario you need before closing the tab, then use **Retry device saving**.
- If stored data cannot be read, automatic saving pauses and the existing bytes are preserved. Back up the `leavewell.v1` localStorage value before retrying; retrying overwrites it.

## Deploy

- **Railway:** use the root Dockerfile, with health check `/healthz`.
- **Cloudflare Workers static assets:** `pnpm run deploy`; preview the packaging with `pnpm run deploy:dry-run`.
- The Node server binds to `127.0.0.1` by default; the container sets `HOST=0.0.0.0`.
