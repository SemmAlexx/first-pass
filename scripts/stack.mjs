import "./setup.mjs";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import net from "node:net";
import { randomUUID } from "node:crypto";
import pg from "pg";
if (existsSync(".env")) process.loadEnvFile(".env");
const test = process.argv.includes("--test"),
  directory = resolve(".artifacts/native"),
  external = process.env.ROWPORT_EXTERNAL_DB === "1";
mkdirSync(directory, { recursive: true, mode: 0o700 });
const cluster = join(directory, "cluster");
let app,
  started = false,
  stopping = false;
for (const port of external ? [8811] : [8811, 8813])
  await new Promise((ok, no) => {
    const s = net.createServer();
    s.once("error", () =>
      no(
        Error(
          "A required local port is occupied; existing services are not modified.",
        ),
      ),
    );
    s.listen(port, "127.0.0.1", () => s.close(ok));
  });
const bin = process.env.ROWPORT_PG_BIN;
function stop() {
  if (stopping) return;
  stopping = true;
  if (app?.exitCode === null) app.kill("SIGTERM");
  else finish();
}
function finish() {
  if (started) {
    started = false;
    execFileSync(
      join(bin, "pg_ctl"),
      ["-D", cluster, "-m", "fast", "-w", "stop"],
      { stdio: "ignore" },
    );
  }
  process.exit(app?.exitCode ?? 0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
try {
  if (!external) {
    if (!bin || !existsSync(join(bin, "pg_ctl")))
      throw Error(
        "Set ROWPORT_PG_BIN to an installed PostgreSQL bin directory, or use the documented local Docker database.",
      );
    const pw = join(directory, "password");
    if (!existsSync(pw))
      writeFileSync(pw, process.env.ROWPORT_DB_PASSWORD, {
        mode: 0o600,
        flag: "wx",
      });
    if (!existsSync(join(cluster, "PG_VERSION")))
      execFileSync(
        join(bin, "initdb"),
        [
          "-D",
          cluster,
          "-U",
          "rowport",
          "--pwfile",
          pw,
          "--auth-host=scram-sha-256",
          "--auth-local=scram-sha-256",
          "--encoding=UTF8",
          "--locale=C",
        ],
        { stdio: "ignore" },
      );
    execFileSync(
      join(bin, "pg_ctl"),
      [
        "-D",
        cluster,
        "-l",
        join(directory, "postgres.log"),
        "-o",
        "-h 127.0.0.1 -p 8813 -k ''",
        "-w",
        "start",
      ],
      { stdio: "ignore" },
    );
    started = true;
    const c = new pg.Client({
      host: "127.0.0.1",
      port: 8813,
      user: "rowport",
      password: process.env.ROWPORT_DB_PASSWORD,
      database: "postgres",
    });
    await c.connect();
    if (
      !(await c.query("SELECT 1 FROM pg_database WHERE datname='rowport'"))
        .rowCount
    )
      await c.query("CREATE DATABASE rowport");
    await c.end();
  }
  const env = {
    ...process.env,
    ...(test
      ? { ROWPORT_SCHEMA: "rp_browser_" + randomUUID().replaceAll("-", "") }
      : {}),
  };
  app = spawn(process.execPath, ["server/index.mjs"], {
    stdio: "inherit",
    env,
  });
  app.on("exit", finish);
} catch (e) {
  if (started)
    execFileSync(
      join(bin, "pg_ctl"),
      ["-D", cluster, "-m", "fast", "-w", "stop"],
      { stdio: "ignore" },
    );
  throw e;
}
