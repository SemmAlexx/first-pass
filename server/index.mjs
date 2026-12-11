import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { randomBytes } from "node:crypto";
import { Store } from "./store.mjs";
import { Refusal, csvExport } from "./domain.mjs";
process.umask(0o077);
const origin = "http://127.0.0.1:8811",
  root = resolve("frontend/dist"),
  csrf = randomBytes(32).toString("hex");
let store,
  ready = false,
  closing = false;
async function bytes(req, max) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max)
      throw new Refusal("Request exceeds the local size limit.", 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function json(req) {
  if ((req.headers["content-type"] ?? "").split(";")[0] !== "application/json")
    throw new Refusal("Use JSON for this operation.", 415);
  try {
    return JSON.parse(await bytes(req, 32768));
  } catch (e) {
    if (e instanceof Refusal) throw e;
    throw new Refusal("Malformed JSON.", 400);
  }
}
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  );
  const send = (code, data, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type });
    res.end(type === "application/json" ? JSON.stringify(data) : data);
  };
  try {
    if (req.headers.host !== "127.0.0.1:8811")
      throw new Refusal("Use the configured loopback address.", 400);
    if (!ready || closing)
      throw new Refusal("The workspace is starting or stopping.", 503);
    const url = new URL(req.url, origin),
      path = url.pathname,
      match = path.match(
        /^\/api\/batches\/([0-9a-f-]{36})(?:\/(plan|apply|rollback|evidence|quarantine))?$/,
      );
    if (req.method === "GET") {
      if (path === "/api/health") {
        send(200, { ready: true });
        return;
      }
      if (path === "/api/state") {
        send(200, {
          csrf,
          revision: await store.revision(),
          contacts: await store.contacts(),
          batches: await store.list(),
          database: "PostgreSQL",
          scope:
            "Local single-operator reference; synthetic examples. No external CRM connected.",
        });
        return;
      }
      if (path === "/api/contacts.csv") {
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="rowport-contacts.csv"',
        );
        send(200, await store.exportContacts(), "text/csv; charset=utf-8");
        return;
      }
      if (match) {
        const [, id, kind] = match,
          b = await store.batch(id);
        if (kind === "evidence") {
          res.setHeader(
            "Content-Disposition",
            'attachment; filename="rowport-evidence.json"',
          );
          send(200, {
            batch: b,
            scope:
              "Actual PostgreSQL reference. Original CSV, dry-run decisions and versioned changes; no external CRM integration.",
          });
          return;
        }
        if (kind === "quarantine") {
          if (!b.plan) throw new Refusal("Build a preview first.");
          res.setHeader(
            "Content-Disposition",
            'attachment; filename="rowport-quarantine.csv"',
          );
          send(
            200,
            csvExport([
              ["source_record", "reasons", ...b.csv.headers],
              ...b.plan.rows
                .filter((r) => r.kind === "quarantine")
                .map((r) => [r.row, r.reasons.join("; "), ...r.raw]),
            ]),
            "text/csv; charset=utf-8",
          );
          return;
        }
        if (!kind) {
          send(200, b);
          return;
        }
      }
      if (path.startsWith("/api/")) throw new Refusal("Not found.", 404);
      const file = resolve(
        root,
        "." + (path === "/" ? "/index.html" : decodeURIComponent(path)),
      );
      if (!file.startsWith(root + "/")) throw new Refusal("Not found.", 404);
      send(
        200,
        await readFile(file),
        {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".png": "image/png",
        }[extname(file)] ?? "application/octet-stream",
      );
      return;
    }
    if (req.method !== "POST") throw new Refusal("Method not supported.", 405);
    if (
      req.headers["x-csrf-token"] !== csrf ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      throw new Refusal("Refresh the local workspace before acting.", 403);
    if (path === "/api/batches/sample") {
      send(
        201,
        await store.upload(
          "synthetic-contacts.csv",
          await readFile("fixtures/contacts.csv"),
        ),
      );
      return;
    }
    if (path === "/api/batches") {
      const name = url.searchParams.get("name");
      if (!name || name.length > 100 || /[\x00-\x1f/\\]/.test(name))
        throw new Refusal("Use a simple CSV filename.");
      send(201, await store.upload(name, await bytes(req, 2 * 1024 * 1024)));
      return;
    }
    if (match) {
      const [, id, kind] = match,
        input = await json(req);
      if (kind === "plan") {
        send(200, await store.plan(id, input.mapping));
        return;
      }
      if (kind === "apply") {
        send(200, await store.apply(id, input));
        return;
      }
      if (kind === "rollback") {
        send(200, await store.rollback(id, input));
        return;
      }
    }
    const edit = path.match(/^\/api\/contacts\/([0-9a-f-]{36})$/);
    if (edit) {
      await store.edit(edit[1], await json(req));
      send(200, { saved: true });
      return;
    }
    throw new Refusal("Not found.", 404);
  } catch (e) {
    send(e.status ?? (e.code === "ENOENT" ? 404 : 422), {
      detail:
        e.code === "ENOENT"
          ? "Not found."
          : e.code === "23505"
            ? "Target uniqueness conflict. No changes were committed."
            : (e.message ?? "Local operation refused."),
    });
  }
});
await new Promise((ok, no) => {
  server.once("error", no);
  server.listen(8811, "127.0.0.1", ok);
});
try {
  store = new Store();
  await store.init();
  ready = true;
  console.log("First Pass ready at " + origin + " with actual local PostgreSQL.");
} catch (e) {
  server.close();
  await store?.close();
  throw e;
}
const stop = () => {
  closing = true;
  server.close(async () => {
    await store.close();
    process.exit(0);
  });
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
