import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";
export class Refusal extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const fields = ["external_id", "full_name", "email", "company"];
export function readCsv(bytes) {
  if (bytes.length > 2 * 1024 * 1024)
    throw new Refusal("CSV exceeds the 2 MiB reference limit.", 413);
  let text, rows;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\0")) throw Error();
    rows = parse(text, {
      bom: true,
      skip_empty_lines: true,
      max_record_size: 8192,
      relax_column_count: false,
    });
  } catch {
    throw new Refusal(
      "Use well-formed UTF-8 comma-separated CSV with a header and consistent columns.",
    );
  }
  if (rows.length < 2 || rows.length > 1001)
    throw new Refusal("Use a header and 1–1,000 data rows.");
  const headers = rows.shift().map((h) => h.trim());
  if (
    headers.length < 3 ||
    headers.length > 20 ||
    headers.some((h) => !h || h.length > 80) ||
    new Set(headers).size !== headers.length
  )
    throw new Refusal("Use 3–20 unique, non-empty header names.");
  return { headers, rows };
}
export function mappingFor(mapping, headers) {
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping))
    throw new Refusal("Map the source columns first.");
  const result = {};
  for (const f of fields) {
    const v = mapping[f];
    if (f === "company" && (v === null || v === "")) {
      result[f] = null;
      continue;
    }
    if (typeof v !== "string" || !headers.includes(v))
      throw new Refusal("Choose a source column for " + f + ".");
    result[f] = v;
  }
  const selected = Object.values(result).filter((v) => v !== null);
  if (new Set(selected).size !== selected.length)
    throw new Refusal("Map each source column at most once.");
  return result;
}
export function normalize(input) {
  const clean = (s) =>
    typeof s === "string" ? s.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  const value = {
    external_id: clean(input.external_id),
    full_name: clean(input.full_name),
    email: clean(input.email).toLowerCase(),
    company: input.company === null ? null : clean(input.company),
  };
  const reasons = [];
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(value.external_id))
    reasons.push("Invalid external ID");
  if (
    value.full_name.length < 2 ||
    value.full_name.length > 120 ||
    /[\x00-\x1f]/.test(value.full_name)
  )
    reasons.push("Invalid full name");
  if (
    value.email.length > 200 ||
    !/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value.email)
  )
    reasons.push("Invalid email");
  if (
    value.company !== null &&
    (value.company.length > 120 || /[\x00-\x1f]/.test(value.company))
  )
    reasons.push("Invalid company");
  return { value, reasons };
}
export function makePlan(csv, mapping, target, revision) {
  const mapped = mappingFor(mapping, csv.headers);
  const rows = csv.rows.map((raw, i) => {
    const source = Object.fromEntries(
      fields.map((f) => [
        f,
        mapped[f] === null ? null : raw[csv.headers.indexOf(mapped[f])],
      ]),
    );
    return { row: i + 2, raw, ...normalize(source) };
  });
  const ids = new Map(),
    emails = new Map();
  for (const r of rows) {
    if (r.value.external_id)
      ids.set(r.value.external_id, (ids.get(r.value.external_id) ?? 0) + 1);
    if (r.value.email)
      emails.set(r.value.email, (emails.get(r.value.email) ?? 0) + 1);
  }
  const targetById = new Map(target.map((r) => [r.external_id, r])),
    targetByEmail = new Map(target.map((r) => [r.email, r]));
  const decisions = rows.map((r) => {
    const reasons = [...r.reasons];
    if (ids.get(r.value.external_id) > 1)
      reasons.push("Repeated external ID in source");
    if (emails.get(r.value.email) > 1) reasons.push("Repeated email in source");
    const before = targetById.get(r.value.external_id) ?? null,
      mail = targetByEmail.get(r.value.email);
    if (mail && mail.external_id !== r.value.external_id)
      reasons.push("Email belongs to another target external ID");
    const after = {
      ...r.value,
      company:
        r.value.company === null ? (before?.company ?? "") : r.value.company,
    };
    const kind = reasons.length
      ? "quarantine"
      : !before
        ? "create"
        : fields.every((f) => before[f] === after[f])
          ? "unchanged"
          : "update";
    return { row: r.row, raw: r.raw, kind, reasons, before, after };
  });
  const counts = { create: 0, update: 0, unchanged: 0, quarantine: 0 };
  for (const r of decisions) counts[r.kind]++;
  return {
    mapping: mapped,
    revision,
    counts,
    total: decisions.length,
    rows: decisions,
  };
}
export const csvExport = (rows) =>
  rows
    .map((row) =>
      row
        .map((value) => {
          let s = String(value ?? "");
          if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
          return '"' + s.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n") + "\r\n";
