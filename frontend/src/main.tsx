import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
type Contact = {
  id: string;
  external_id: string;
  full_name: string;
  email: string;
  company: string;
  rev: number;
};
type Mapping = Record<string, string | null>;
type Decision = {
  row: number;
  kind: string;
  reasons: string[];
  raw: string[];
  before: Contact | null;
  after: Omit<Contact, "id" | "rev">;
};
type Plan = {
  revision: number;
  total: number;
  targetFingerprint: string;
  counts: Record<string, number>;
  rows: Decision[];
};
type Batch = {
  id: string;
  name: string;
  sha: string;
  status: string;
  created: string;
  plan_hash: string | null;
  mapping: Mapping | null;
  plan: Plan | null;
  receipt: {
    sourceRows: number;
    writes: number;
    revision: number;
    counts: Record<string, number>;
  } | null;
  csv: { headers: string[]; rows: string[][] };
  events: { kind: string; note: string; created: string }[];
};
type State = {
  csrf: string;
  revision: number;
  contacts: Contact[];
  batches: Pick<
    Batch,
    "id" | "name" | "sha" | "status" | "created" | "receipt"
  >[];
  database: string;
};
const columns = ["external_id", "full_name", "email", "company"];
const labels: Record<string, string> = {
  external_id: "External ID",
  full_name: "Full name",
  email: "Email address",
  company: "Company",
};
const statuses: Record<string, string> = {
  create: "Create",
  update: "Update",
  unchanged: "Unchanged",
  quarantine: "Quarantine",
};
async function api(path: string, init?: RequestInit) {
  const r = await fetch(path, init);
  const x = await r.json();
  if (!r.ok) throw Error(x.detail ?? "Local request refused.");
  return x;
}
function App() {
  const [state, setState] = useState<State | null>(null),
    [batch, setBatch] = useState<Batch | null>(null),
    [mapping, setMapping] = useState<Mapping>({}),
    [view, setView] = useState("Import workspace"),
    [filter, setFilter] = useState("all"),
    [note, setNote] = useState(""),
    [ack, setAck] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [rollbackConfirm, setRollbackConfirm] = useState(false),
    [edit, setEdit] = useState<Contact | null>(null),
    [editNote, setEditNote] = useState("");
  const upload = useRef<HTMLInputElement>(null),
    selected = useRef("");
  async function refresh() {
    const s = await api("/api/state");
    setState(s);
    return s;
  }
  async function load(id: string) {
    selected.current = id;
    const b = await api("/api/batches/" + id);
    if (selected.current === id) {
      setBatch(b);
      setMapping(
        b.mapping ??
          Object.fromEntries(
            columns.map((k) => [
              k,
              b.csv.headers.includes(k) ? k : k === "company" ? null : "",
            ]),
          ),
      );
      setAck(false);
      setNote("");
      setRollbackConfirm(false);
      setFilter("all");
    }
    return b;
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  async function post(path: string, value: unknown) {
    if (!state) throw Error("Workspace is starting.");
    return api(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": state.csrf,
      },
      body: JSON.stringify(value),
    });
  }
  async function sample() {
    setBusy(true);
    setError("");
    try {
      const b = await post("/api/batches/sample", {});
      await refresh();
      await load(b.id);
      setView("Import workspace");
      setNotice(
        "Synthetic CSV loaded. Review the mapping before building a plan.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sample refused.");
    } finally {
      setBusy(false);
    }
  }
  async function ingest(file?: File) {
    if (!file || !state) return;
    setBusy(true);
    setError("");
    try {
      const b = await api(
        "/api/batches?name=" + encodeURIComponent(file.name),
        {
          method: "POST",
          headers: {
            "X-CSRF-Token": state.csrf,
            "Content-Type": "application/octet-stream",
          },
          body: file,
        },
      );
      await refresh();
      await load(b.id);
      setView("Import workspace");
      setNotice("CSV stored. No target records have been changed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "CSV refused.");
    } finally {
      setBusy(false);
      if (upload.current) upload.current.value = "";
    }
  }
  async function action(kind: string) {
    if (!batch) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const b = await post(
        "/api/batches/" + batch.id + "/" + kind,
        kind === "plan"
          ? { mapping }
          : { planHash: batch.plan_hash, note, acceptQuarantine: ack },
      );
      setBatch(b);
      setRollbackConfirm(false);
      await refresh();
      setNotice(
        kind === "plan"
          ? "Preview built. The PostgreSQL target is unchanged."
          : kind === "apply"
            ? "Batch committed. Receipt and before/after evidence recorded."
            : "Rollback committed. Restored contacts have new versions.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation refused.");
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  async function saveContact() {
    if (!edit) return;
    setBusy(true);
    setError("");
    try {
      await post("/api/contacts/" + edit.id, { ...edit, note: editNote });
      await refresh();
      setEdit(null);
      setEditNote("");
      setNotice(
        "Contact saved with a new version. Earlier previews must be rebuilt.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Edit refused.");
    } finally {
      setBusy(false);
    }
  }
  const mappingChanged =
    !!batch?.plan &&
    columns.some((k) => (mapping[k] ?? null) !== (batch.mapping?.[k] ?? null));
  const counts = batch?.plan?.counts;
  const rows =
    batch?.plan?.rows.filter((r) => filter === "all" || r.kind === filter) ??
    [];
  const completed = batch && ["applied", "rolled_back"].includes(batch.status);
  return (
    <div className="shell">
      <aside>
        <a className="brand" href="/">
          <span>▥</span>RowPort
        </a>
        <div className="workspace">
          <span>R</span>
          <div>
            Migration workspace<small>Local reference directory</small>
          </div>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Workspace">
          {["Import workspace", "Target contacts", "How it works"].map(
            (v, i) => (
              <button
                key={v}
                aria-label={v}
                className={view === v ? "active" : ""}
                onClick={() => {
                  setView(v);
                  setError("");
                }}
              >
                <span aria-hidden="true">{["⇥", "▦", "⊙"][i]}</span>
                {v}
              </button>
            ),
          )}
        </nav>
        <div className="side-note">
          <i />
          Actual PostgreSQL
          <p>
            Review the plan.
            <br />
            Account for every row.
          </p>
          <a
            href="https://github.com/SemmAlexx/rowport"
            target="_blank"
            rel="noreferrer"
          >
            Source & acceptance evidence ↗
          </a>
        </div>
      </aside>
      <main>
        <header>
          <span>
            Workspace <b>/</b> {view}
          </span>
          <span className="db-tag">
            <i />
            POSTGRESQL · REV {state?.revision ?? "—"}
          </span>
        </header>
        <div className="content">
          <div className="title">
            <div>
              <p className="eyebrow">ROWPORT / DATA MIGRATION REFERENCE</p>
              <h1>
                {view === "Import workspace"
                  ? "A clear plan for every row."
                  : view === "Target contacts"
                    ? "The data, after the decision."
                    : "A move you can explain."}
              </h1>
              <p className="subtitle">
                {view === "Import workspace"
                  ? "Map the source. Inspect the changes. Commit with evidence."
                  : view === "Target contacts"
                    ? "Actual records read from the local PostgreSQL target."
                    : "Source fingerprints, explicit decisions and a guarded return path."}
              </p>
            </div>
            <div className="top-actions">
              <button className="secondary" disabled={busy} onClick={sample}>
                Load synthetic sample
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => upload.current?.click()}
              >
                ＋ Upload CSV
              </button>
            </div>
          </div>
          <input
            className="file-input"
            type="file"
            accept=".csv"
            ref={upload}
            aria-label="Upload CSV file"
            onChange={(e) => ingest(e.target.files?.[0])}
          />
          <div className="scope-banner">
            <span>LOCAL REFERENCE</span>
            <p>
              Synthetic examples · Single operator · No Salesforce, HubSpot or
              other external CRM connection
            </p>
          </div>
          {error && (
            <div className="error" role="alert">
              <strong>Operation refused</strong>
              <p>{error}</p>
              <button onClick={() => setError("")}>Dismiss</button>
            </div>
          )}
          {notice && (
            <div className="notice" role="status">
              ✓ {notice}
            </div>
          )}
          <div className="metrics">
            <Metric
              title="Target contacts"
              value={String(state?.contacts.length ?? 0)}
              note="Actual PostgreSQL rows"
            />
            <Metric
              title="Import batches"
              value={String(state?.batches.length ?? 0)}
              note="Source bytes and decisions retained"
            />
            <Metric
              title="Target revision"
              value={String(state?.revision ?? "—")}
              note="Changed by committed target operations"
            />
          </div>
          {view === "Import workspace" && (
            <div className="workspace-grid">
              <section className="batch-list">
                <div className="section-heading">
                  <h2>Source batches</h2>
                  <span>{state?.batches.length ?? 0}</span>
                </div>
                {state?.batches.length ? (
                  state.batches.map((b) => (
                    <button
                      className={
                        "batch-item " + (b.id === batch?.id ? "selected" : "")
                      }
                      key={b.id}
                      onClick={() => {
                        load(b.id).catch((e) => setError(e.message));
                        setError("");
                      }}
                    >
                      <span className="file-mark">CSV</span>
                      <div>
                        <strong>{b.name}</strong>
                        <small>{b.sha.slice(0, 12)}…</small>
                        <span className={"badge " + b.status}>
                          {b.status.replaceAll("_", " ")}
                        </span>
                      </div>
                      <span className="batch-arrow">↗</span>
                    </button>
                  ))
                ) : (
                  <div className="list-empty">
                    <span>⇥</span>
                    <p>Your first import starts with a source file.</p>
                  </div>
                )}
                <div className="batch-note">
                  <span>◇</span>
                  <p>
                    Original source bytes remain separate from normalized values
                    and target changes.
                  </p>
                </div>
              </section>
              <section className="batch-panel">
                {!batch ? (
                  <div className="empty-workspace">
                    <span className="empty-symbol">⇥</span>
                    <p className="eyebrow">BEFORE THE FIRST WRITE</p>
                    <h2>Start with a reviewable source.</h2>
                    <p>
                      Upload a UTF-8 CSV or load the synthetic sample. Every
                      record is classified as create, update, unchanged or
                      quarantine before anything is committed.
                    </p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={sample}
                    >
                      Explore the synthetic sample{" "}
                      <span aria-hidden="true">→</span>
                    </button>
                    <div className="empty-steps">
                      <span>01 · MAP</span>
                      <span>02 · REVIEW</span>
                      <span>03 · COMMIT</span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="batch-heading">
                      <div>
                        <p className="eyebrow">
                          SOURCE / {batch.csv.rows.length} DATA ROWS
                        </p>
                        <h2>{batch.name}</h2>
                        <p>
                          SHA-256 <code>{batch.sha.slice(0, 18)}…</code>
                        </p>
                      </div>
                      <span className={"badge " + batch.status}>
                        {batch.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <div className="progress">
                      <span className="active">01 Map columns</span>
                      <span className={batch.plan ? "active" : ""}>
                        02 Review plan
                      </span>
                      <span className={completed ? "active" : ""}>
                        03 Commit & reconcile
                      </span>
                    </div>
                    <section className="mapping">
                      <div className="mapping-title">
                        <div>
                          <h3>Column mapping</h3>
                          <p>
                            Required fields must come from different source
                            columns.
                          </p>
                        </div>
                        {!completed && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() => action("plan")}
                          >
                            {batch.plan ? "Rebuild preview" : "Build preview"}
                          </button>
                        )}
                      </div>
                      <div className="mapping-grid">
                        {columns.map((k) => (
                          <label key={k}>
                            {labels[k]}
                            {k === "company" && <small> optional</small>}
                            <select
                              aria-label={"Map " + k}
                              disabled={!!completed || busy}
                              value={mapping[k] ?? ""}
                              onChange={(e) =>
                                setMapping({
                                  ...mapping,
                                  [k]: e.target.value || null,
                                })
                              }
                            >
                              <option value="">
                                {k === "company"
                                  ? "Preserve existing / blank for new"
                                  : "Choose source column…"}
                              </option>
                              {batch.csv.headers.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </section>
                    {!batch.plan ? (
                      <section className="source-preview">
                        <h3>Source preview</h3>
                        <p>
                          First three data records, unchanged from the uploaded
                          file.
                        </p>
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                {batch.csv.headers.map((h) => (
                                  <th key={h}>{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {batch.csv.rows.slice(0, 3).map((r, i) => (
                                <tr key={i}>
                                  {r.map((v, n) => (
                                    <td key={n}>{v}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ) : (
                      <>
                        <section className="plan-summary">
                          <div className="plan-title">
                            <div>
                              <h3>Dry-run decisions</h3>
                              <p>
                                Target revision {batch.plan.revision} · Plan{" "}
                                <code>{batch.plan_hash?.slice(0, 12)}…</code>
                              </p>
                            </div>
                            <a
                              className="text-button"
                              href={"/api/batches/" + batch.id + "/evidence"}
                              download
                            >
                              Export evidence ↗
                            </a>
                          </div>
                          <div className="decision-counts">
                            {[
                              "create",
                              "update",
                              "unchanged",
                              "quarantine",
                            ].map((k) => (
                              <button
                                key={k}
                                className={
                                  k + " " + (filter === k ? "selected" : "")
                                }
                                onClick={() =>
                                  setFilter(filter === k ? "all" : k)
                                }
                              >
                                <span>{statuses[k]}</span>
                                <strong>{counts?.[k] ?? 0}</strong>
                              </button>
                            ))}
                          </div>
                          <div className="filter-label">
                            <span>
                              {filter === "all"
                                ? "All source records"
                                : statuses[filter]}{" "}
                              · {rows.length} rows
                            </span>
                            <button
                              className="text-button"
                              onClick={() => setFilter("all")}
                            >
                              Show all rows
                            </button>
                          </div>
                          <div className="table-scroll">
                            <table>
                              <thead>
                                <tr>
                                  <th>Record</th>
                                  <th>Decision</th>
                                  <th>External ID / name</th>
                                  <th>Email / company</th>
                                  <th>Reason / change</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rows.map((r) => (
                                  <tr key={r.row}>
                                    <td>{r.row}</td>
                                    <td>
                                      <span className={"badge " + r.kind}>
                                        {statuses[r.kind]}
                                      </span>
                                    </td>
                                    <td>
                                      <strong>{r.after.external_id}</strong>
                                      <small>{r.after.full_name}</small>
                                    </td>
                                    <td>
                                      {r.after.email}
                                      <small>{r.after.company}</small>
                                    </td>
                                    <td className="reason-cell">
                                      {r.reasons.length
                                        ? r.reasons.join(" · ")
                                        : r.kind === "update"
                                          ? columns
                                              .filter(
                                                (k) =>
                                                  r.before?.[
                                                    k as keyof Contact
                                                  ] !==
                                                  r.after[
                                                    k as keyof typeof r.after
                                                  ],
                                              )
                                              .map(
                                                (k) =>
                                                  labels[k] +
                                                  ": " +
                                                  String(
                                                    r.before?.[
                                                      k as keyof Contact
                                                    ],
                                                  ) +
                                                  " → " +
                                                  String(
                                                    r.after[
                                                      k as keyof typeof r.after
                                                    ],
                                                  ),
                                              )
                                              .join(" · ")
                                          : r.kind === "create"
                                            ? "New external ID and email"
                                            : r.kind === "unchanged"
                                              ? "Matches the normalized target"
                                              : "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </section>
                        <section className="commit-panel">
                          <div className="commit-header">
                            <span className="commit-icon">
                              {batch.status === "applied"
                                ? "✓"
                                : batch.status === "rolled_back"
                                  ? "↶"
                                  : "⇥"}
                            </span>
                            <div>
                              <h3>
                                {batch.status === "applied"
                                  ? "Committed, with a reconciliation receipt."
                                  : batch.status === "rolled_back"
                                    ? "Rollback recorded. History retained."
                                    : "Review before the first write."}
                              </h3>
                              <p>
                                {batch.status === "planned"
                                  ? "Apply uses the stored plan hash and rechecks the actual target snapshot."
                                  : batch.status === "applied"
                                    ? "This receipt describes the committed batch, not future edits to its contacts."
                                    : "Original source, plan and change history remain available."}
                              </p>
                            </div>
                          </div>
                          {batch.receipt && (
                            <div className="reconciliation">
                              <span>
                                {batch.receipt.sourceRows} source rows
                              </span>
                              <b>=</b>
                              <span>{batch.receipt.counts.create} created</span>
                              <b>+</b>
                              <span>{batch.receipt.counts.update} updated</span>
                              <b>+</b>
                              <span>
                                {batch.receipt.counts.unchanged} unchanged
                              </span>
                              <b>+</b>
                              <span>
                                {batch.receipt.counts.quarantine} quarantined
                              </span>
                            </div>
                          )}
                          {batch.status === "planned" && (
                            <>
                              {mappingChanged && (
                                <p role="status" className="error">
                                  Mapping changed. Rebuild the preview before
                                  applying.
                                </p>
                              )}
                              {!!counts?.quarantine && (
                                <label className="ack">
                                  <input
                                    type="checkbox"
                                    checked={ack}
                                    onChange={(e) => setAck(e.target.checked)}
                                    aria-label="Acknowledge quarantined rows"
                                  />
                                  <span>
                                    I acknowledge that {counts.quarantine}{" "}
                                    quarantined source rows will not enter the
                                    target.{" "}
                                    <a
                                      href={
                                        "/api/batches/" +
                                        batch.id +
                                        "/quarantine"
                                      }
                                      download
                                    >
                                      Download their reasons ↗
                                    </a>
                                  </span>
                                </label>
                              )}
                              <label className="note-label">
                                Review reason
                                <textarea
                                  aria-label="Review reason"
                                  value={note}
                                  onChange={(e) => setNote(e.target.value)}
                                  maxLength={500}
                                  placeholder="What did you check before applying this plan?"
                                />
                              </label>
                              <button
                                className="primary"
                                disabled={
                                  busy ||
                                  mappingChanged ||
                                  note.trim().length < 5 ||
                                  (!!counts?.quarantine && !ack)
                                }
                                onClick={() => action("apply")}
                              >
                                Apply reviewed plan
                              </button>
                            </>
                          )}
                          {batch.status === "applied" && (
                            <>
                              <label className="note-label">
                                Rollback reason
                                <textarea
                                  aria-label="Rollback reason"
                                  value={note}
                                  onChange={(e) => setNote(e.target.value)}
                                  maxLength={500}
                                  placeholder="Explain why this batch should be reverted…"
                                />
                              </label>
                              {!rollbackConfirm ? (
                                <button
                                  className="secondary"
                                  disabled={busy || note.trim().length < 5}
                                  onClick={() => setRollbackConfirm(true)}
                                >
                                  Review rollback
                                </button>
                              ) : (
                                <div
                                  className="rollback-confirm"
                                  role="group"
                                  aria-label="Confirm rollback"
                                >
                                  <p>
                                    Revert only this batch's writes? If any
                                    affected row changed afterward, the entire
                                    rollback will be refused.
                                  </p>
                                  <button
                                    className="danger"
                                    disabled={busy}
                                    onClick={() => action("rollback")}
                                  >
                                    Confirm rollback
                                  </button>
                                  <button
                                    className="text-button"
                                    onClick={() => setRollbackConfirm(false)}
                                  >
                                    Keep batch
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </section>
                        <section className="history">
                          <h3>Decision history</h3>
                          {batch.events.map((e, i) => (
                            <div key={i}>
                              <span className="event-dot" />
                              <div>
                                <strong>{e.kind.replaceAll("_", " ")}</strong>
                                <p>{e.note}</p>
                                <small>
                                  {new Date(e.created).toLocaleString()}
                                </small>
                              </div>
                            </div>
                          ))}
                        </section>
                      </>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
          {view === "Target contacts" && (
            <section className="contacts-panel">
              <div className="section-heading">
                <div>
                  <h2>PostgreSQL target directory</h2>
                  <p>Current committed contacts · revision {state?.revision}</p>
                </div>
                <a className="secondary" href="/api/contacts.csv" download>
                  Export target CSV ↗
                </a>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>External ID</th>
                      <th>Full name</th>
                      <th>Email</th>
                      <th>Company</th>
                      <th>Version</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state?.contacts.map((c) => (
                      <tr key={c.id}>
                        <td>{c.external_id}</td>
                        <td>
                          <strong>{c.full_name}</strong>
                        </td>
                        <td>{c.email}</td>
                        <td>{c.company}</td>
                        <td>{c.rev}</td>
                        <td>
                          <button
                            className="text-button"
                            aria-label={"Edit " + c.external_id}
                            onClick={() => {
                              setEdit({ ...c });
                              setEditNote("");
                            }}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {edit && (
                <form
                  className="edit-panel"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveContact();
                  }}
                >
                  <div className="section-heading">
                    <h3>
                      Edit {edit.external_id} · version {edit.rev}
                    </h3>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setEdit(null)}
                    >
                      Close
                    </button>
                  </div>
                  <div className="mapping-grid">
                    {(["full_name", "email", "company"] as const).map((k) => (
                      <label key={k}>
                        {labels[k]}
                        <input
                          aria-label={"Edit " + k}
                          value={edit[k]}
                          onChange={(e) =>
                            setEdit({ ...edit, [k]: e.target.value })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <label className="note-label">
                    Edit reason
                    <textarea
                      aria-label="Edit reason"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      maxLength={500}
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={busy || editNote.trim().length < 5}
                  >
                    Save target change
                  </button>
                </form>
              )}
              <p className="muted">
                Manual changes increment contact and target revisions. Earlier
                dry runs become stale, and a rollback will not overwrite a later
                change to an affected contact.
              </p>
            </section>
          )}
          {view === "How it works" && (
            <section className="about-panel">
              <div className="about-grid">
                {[
                  [
                    "01",
                    "Keep the source unchanged",
                    "The original UTF-8 CSV bytes and SHA-256 fingerprint are retained. Mapping is explicit. Unicode text is normalized and emails lowercased for the documented comparison policy.",
                  ],
                  [
                    "02",
                    "Classify every record",
                    "Invalid fields, repeated source IDs/emails and target ownership conflicts are quarantined. No first-row-wins deduplication or automatic merge is performed.",
                  ],
                  [
                    "03",
                    "Apply a sealed preview",
                    "The source, mapping, decisions and target fingerprint form a plan hash. The actual PostgreSQL target is locked and checked again before any row is written.",
                  ],
                  [
                    "04",
                    "Revert without erasing later work",
                    "Before/after row versions are retained. A rollback checks every affected row before writing anything. Restored rows receive new versions; audit history is not rewound.",
                  ],
                ].map(([n, h, p]) => (
                  <article key={n}>
                    <span>{n}</span>
                    <h2>{h}</h2>
                    <p>{p}</p>
                  </article>
                ))}
              </div>
              <div className="reference-boundary">
                <h3>Reference boundary</h3>
                <p>
                  One local operator and one fixed contact schema, with at most
                  1,000 source rows per batch. No sign-in, external CRM,
                  tax/accounting migration, arbitrary schema discovery or
                  production hosting is claimed. Source record numbers identify
                  parsed CSV records; a quoted multi-line field can span more
                  than one physical line.
                </p>
              </div>
            </section>
          )}
          <footer>
            <span>
              RowPort <b>·</b> Move the data. Keep the evidence.
            </span>
            <span>PostgreSQL / Source fingerprints / Guarded rollback</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
function Metric({
  title,
  value,
  note,
}: {
  title: string;
  value: string;
  note: string;
}) {
  return (
    <section className="metric">
      <p>{title}</p>
      <strong>{value}</strong>
      <small>{note}</small>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
