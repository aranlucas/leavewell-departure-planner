// @vitest-environment node
// Runs the verify guide's Clean up section against small stand-in processes.
// Each case stages a run the way Launch leaves it, then checks what cleanup
// signals and removes. Unsafe state must stop cleanup before any side effect.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const guide = readFileSync(join(import.meta.dirname, "../.agents/skills/verify/SKILL.md"), "utf8");

const section = guide.slice(guide.indexOf("## Clean up"));

const cleanup =
  /```sh\n([\s\S]*?)```/.exec(section.slice(0, section.indexOf("\n## ", 5)))?.[1] ?? "";

const shells = ["/bin/bash", "/bin/zsh"].filter((shell) => existsSync(shell));

// The guide targets macOS (BSD stat, lsof); elsewhere the shell cases are skipped.
const hasTools =
  process.platform === "darwin" &&
  spawnSync("sh", ["-c", "command -v lsof && command -v ps"]).status === 0;

// Stubs for tools that the guide's other blocks define or that need the real app.
const stubs = `
cli() { :; }
portless() { echo "portless $*"; }
alive() { ps -o pid=,lstart= -p "$(paste -sd, - < "$1")"; }
`;

const faults = [
  ["ps fails", "ps() { return 1; }"],
  ["ps lists nothing", "ps() { :; }"],
  ["lsof fails", "lsof() { return 1; }"],
  ["lsof lists nothing", "lsof() { :; }"],
  [
    "the saved app is hidden from ps and lsof",
    `ps() { command ps "$@" | awk -v hide="$CHILD" '$1 != hide'; }
lsof() { command lsof "$@" | awk -v hide="p$CHILD" '/^p/ { skip = ($0 == hide) } !skip'; }`,
  ],
] as const;

let roots: string[] = [];

let processes: ChildProcess[] = [];

// A zombie has exited even though its PID still answers, so read its state.
function isAlive(pid: number) {
  const state = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });

  return state.status === 0 && state.stdout.trim() !== "" && !state.stdout.trim().startsWith("Z");
}

afterEach(() => {
  for (const child of processes) {
    child.kill("SIGKILL");
  }

  for (const root of roots) {
    const record = join(root, "app.pid");
    const pid = existsSync(record) ? Number(readFileSync(record, "utf8")) : 0;

    if (pid > 1 && isAlive(pid)) {
      process.kill(pid, "SIGKILL");
    }

    rmSync(root, { recursive: true, force: true });
  }

  processes = [];
  roots = [];
});

function stage() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "verify-cleanup-")));

  roots.push(root);
  // Hooks export GIT_DIR, so initialize the stand-in checkout without inheriting it.
  spawnSync("git", ["init", "-q", root], { env: { NODE_ENV: "test", PATH: process.env.PATH } });

  const run = join(root, "run");
  const evidence = join(root, "evidence");

  mkdirSync(join(run, "app"), { recursive: true });
  mkdirSync(join(run, "portless"));
  mkdirSync(evidence);

  const ekey = `${statSync(evidence).dev}:${statSync(evidence).ino}`;

  writeFileSync(join(run, ".verify-run"), `${run} ${evidence} ${ekey}\n`);

  const marker = statSync(join(run, ".verify-run"));
  const log = openSync(join(evidence, "app.log"), "a");

  // A waiting sh parent reaps the stand-in app, as the user's shell or launchd would.
  // Node cannot reap it while spawnSync blocks, which would leave a zombie.
  const holder = spawn(
    "sh",
    [
      "-c",
      '(cd "$1" && exec sleep 60) & echo $! > "$2"; wait',
      "sh",
      join(run, "app"),
      join(root, "app.pid"),
    ],
    { cwd: root, stdio: ["ignore", log, log] },
  );

  const decoy = spawn("sleep", ["60"], { cwd: root, stdio: "ignore" });

  processes.push(holder, decoy);
  spawnSync("sh", [
    "-c",
    'for i in $(seq 100); do [ -s "$1" ] && exit 0; sleep 0.02; done; exit 1',
    "sh",
    join(root, "app.pid"),
  ]);

  const app = Number(readFileSync(join(root, "app.pid"), "utf8"));

  writeFileSync(join(run, "pids"), `${app}\n`);

  const started = spawnSync("ps", ["-o", "pid=,lstart=", "-p", String(app)], { encoding: "utf8" });

  writeFileSync(join(run, "started"), started.stdout);

  // An unrelated folder that a stale RUN could point at.
  const other = join(root, "other");

  mkdirSync(other);
  writeFileSync(join(other, "keep"), "unrelated");

  return {
    root,
    run,
    evidence,
    key: `${marker.dev}:${marker.ino}`,
    ekey,
    app,
    decoy: decoy.pid ?? 0,
    other,
  };
}

function clean(
  shell: string,
  state: ReturnType<typeof stage>,
  fault: string,
  vars: Partial<Record<"RUN" | "APP", string>> = {},
) {
  return spawnSync(shell, ["-c", `${stubs}\n${fault}\n${cleanup}`], {
    cwd: state.root,
    encoding: "utf8",
    timeout: 30_000,
    env: {
      NODE_ENV: "test",
      PATH: process.env.PATH,
      HOME: state.root,
      RUN: vars.RUN ?? state.run,
      EVIDENCE: state.evidence,
      KEY: state.key,
      EKEY: state.ekey,
      APP: vars.APP ?? String(state.app),
      CHILD: String(state.app),
    },
  });
}

test("the guide has a Clean up block", () => {
  expect(cleanup).toMatch(/rm -rf/);
});

describe.skipIf(!hasTools).each(shells)("%s", (shell) => {
  test("stops this run's app and removes only the run folder", () => {
    const state = stage();
    const result = clean(shell, state, "");

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain("all stopped");
    expect(existsSync(state.run)).toBe(false);
    expect(isAlive(state.app)).toBe(false);
    expect(isAlive(state.decoy)).toBe(true);
    expect(existsSync(join(state.evidence, "app.log"))).toBe(true);
  });

  test("refuses a stale RUN that points at an unrelated folder", () => {
    const state = stage();
    const result = clean(shell, state, "", { RUN: state.other, APP: String(state.decoy) });

    expect(result.status).not.toBe(0);
    expect(readFileSync(join(state.other, "keep"), "utf8")).toBe("unrelated");
    expect(isAlive(state.decoy)).toBe(true);
    expect(result.stdout).not.toContain("all stopped");
  });

  test("refuses an empty RUN after a failed mktemp", () => {
    const state = stage();
    const result = clean(shell, state, "", { RUN: "", APP: "" });

    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain("all stopped");
    expect(isAlive(state.decoy)).toBe(true);
  });

  test("never signals an APP that is not this run's", () => {
    const state = stage();

    clean(shell, state, "", { APP: String(state.decoy) });
    expect(isAlive(state.decoy)).toBe(true);
  });

  test.each(faults)("keeps the run and its app when %s", (_name, fault) => {
    const state = stage();
    const result = clean(shell, state, fault);

    expect(result.status, result.stdout).not.toBe(0);
    expect(result.stdout).not.toContain("all stopped");
    expect(existsSync(state.run)).toBe(true);
    expect(isAlive(state.app)).toBe(true);
    expect(isAlive(state.decoy)).toBe(true);
  });
});
