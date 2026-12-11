import { test, expect, APIRequestContext } from "@playwright/test";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
const origin = "http://127.0.0.1:8811";
const mapping = {
  external_id: "external_id",
  full_name: "full_name",
  email: "email",
  company: "company",
};
async function state(request: APIRequestContext) {
  return (await request.get("/api/state")).json();
}
async function post(request: APIRequestContext, path: string, data: unknown) {
  const s = await state(request);
  return request.post(path, { headers: { "X-CSRF-Token": s.csrf }, data });
}
async function one(request: APIRequestContext, id: string) {
  const s = await state(request);
  const r = await request.post("/api/batches?name=" + id + ".csv", {
    headers: {
      "X-CSRF-Token": s.csrf,
      "Content-Type": "application/octet-stream",
    },
    data:
      "external_id,full_name,email,company\n" +
      id +
      ",Casey Example," +
      id.toLowerCase() +
      "@example.invalid,Harbor",
  });
  expect(r.status()).toBe(201);
  const b = await r.json();
  const p = await post(request, "/api/batches/" + b.id + "/plan", { mapping });
  return p.json();
}
async function apply(request: APIRequestContext, b: any) {
  const r = await post(request, "/api/batches/" + b.id + "/apply", {
    planHash: b.plan_hash,
    note: "Reviewed this synthetic import plan",
    acceptQuarantine: true,
  });
  expect(r.status()).toBe(200);
  return r.json();
}
async function rollback(request: APIRequestContext, b: any) {
  const r = await post(request, "/api/batches/" + b.id + "/rollback", {
    note: "Restore this synthetic test batch",
  });
  expect(r.status()).toBe(200);
}
test("complete browser flow: map, classify, export, commit and guarded rollback", async ({
  browser,
  request,
}) => {
  mkdirSync("docs", { recursive: true });
  mkdirSync(".artifacts/videos", { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    recordVideo: {
      dir: ".artifacts/videos",
      size: { width: 1440, height: 1000 },
    },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(e.message));
  await page.goto(origin);
  await page.waitForTimeout(1400);
  await expect(
    page.getByRole("heading", { name: "A clear plan for every row." }),
  ).toBeVisible();
  expect((await state(request)).contacts).toHaveLength(3);
  await page.getByRole("button", { name: "Load synthetic sample" }).click();
  await expect(page.getByLabel("Map external_id")).toHaveValue("external_id");
  await page.waitForTimeout(1600);
  await page
    .getByRole("button", { name: "Build preview", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Dry-run decisions" }),
  ).toBeVisible();
  expect((await state(request)).contacts).toHaveLength(3);
  for (const [kind, n] of [
    ["create", 2],
    ["update", 1],
    ["unchanged", 1],
    ["quarantine", 4],
  ])
    await expect(
      page.locator(".decision-counts ." + kind + " strong"),
    ).toHaveText(String(n));
  await page.screenshot({ path: "docs/workspace.png", fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 440));
  await page.waitForTimeout(2000);
  await page.screenshot({ path: "docs/preview.png" });
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.screenshot({ path: "docs/mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Quarantine 4", exact: true }).click();
  await expect(page.locator(".plan-summary tbody tr")).toHaveCount(4);
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: "Show all rows" }).click();
  await expect(page.locator(".plan-summary tbody tr")).toHaveCount(8);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export evidence" }).click();
  const d = await download;
  expect(d.suggestedFilename()).toBe("rowport-evidence.json");
  await d.saveAs(".artifacts/browser-evidence.json");
  await expect(
    page.getByRole("button", { name: "Apply reviewed plan" }),
  ).toBeDisabled();
  await page
    .getByLabel("Review reason", { exact: true })
    .fill("Checked all eight source records and four quarantine reasons.");
  await expect(
    page.getByRole("button", { name: "Apply reviewed plan" }),
  ).toBeDisabled();
  await page.getByLabel("Acknowledge quarantined rows").check();
  await page.waitForTimeout(1800);
  await page.getByRole("button", { name: "Apply reviewed plan" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Committed, with a reconciliation receipt.",
    }),
  ).toBeVisible();
  expect((await state(request)).contacts).toHaveLength(5);
  await page.waitForTimeout(1800);
  await page
    .getByRole("button", { name: "Target contacts", exact: true })
    .click();
  await expect(page.locator(".contacts-panel tbody tr")).toHaveCount(5);
  await page.screenshot({ path: "docs/target.png", fullPage: true });
  await page.waitForTimeout(1800);
  const batch = (await state(request)).batches[0];
  const exportCsv = await request.get("/api/contacts.csv");
  expect(await exportCsv.text()).toContain("'=SUM(1+1)");
  const rejected = await request.get(
    "/api/batches/" + batch.id + "/quarantine",
  );
  expect((await rejected.text()).split("\r\n").filter(Boolean)).toHaveLength(5);
  await page
    .getByRole("button", { name: "Import workspace", exact: true })
    .click();
  await page
    .getByLabel("Rollback reason")
    .fill("Demonstrate recovery to the original synthetic directory.");
  await page
    .getByRole("button", { name: "Review rollback", exact: true })
    .click();
  await expect(
    page.getByRole("group", { name: "Confirm rollback" }),
  ).toBeVisible();
  await page.waitForTimeout(1800);
  await page
    .getByRole("button", { name: "Confirm rollback", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Rollback recorded. History retained." }),
  ).toBeVisible();
  expect((await state(request)).contacts).toHaveLength(3);
  expect(failures).toEqual([]);
  const video = page.video();
  await page.waitForTimeout(2000);
  await context.close();
  copyFileSync(await video!.path(), "docs/demo.webm");
  writeFileSync(
    "docs/demo-evidence.json",
    JSON.stringify(
      {
        scope: "Synthetic local PostgreSQL reference",
        sourceRows: 8,
        decisions: { create: 2, update: 1, unchanged: 1, quarantine: 4 },
        initialContacts: 3,
        appliedContacts: 5,
        rolledBackContacts: 3,
        browserErrors: failures,
      },
      null,
      2,
    ) + "\n",
  );
});
test("CSV file upload uses explicit mapped source names", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Upload CSV file")
    .setInputFiles({
      name: "custom-columns.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "ref,person,mail,business\nUI-201,Alex Example,ui201@example.invalid,Studio",
      ),
    });
  for (const [k, v] of Object.entries({
    external_id: "ref",
    full_name: "person",
    email: "mail",
    company: "business",
  }))
    await page.getByLabel("Map " + k).selectOption(v);
  await page
    .getByRole("button", { name: "Build preview", exact: true })
    .click();
  await expect(page.locator(".decision-counts .create strong")).toHaveText("1");
  expect((await state(request)).contacts).toHaveLength(3);
});
test("changed mapping disables application until preview is rebuilt", async ({
  page,
  request,
}) => {
  const b = await one(request, "MAP-202");
  await page.goto("/");
  await page.locator(".batch-item").filter({ hasText: "MAP-202.csv" }).click();
  await page
    .getByLabel("Review reason", { exact: true })
    .fill("Reviewed source fields before applying");
  await page.getByLabel("Map company").selectOption("");
  await expect(
    page.getByText("Mapping changed. Rebuild the preview before applying."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply reviewed plan" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Rebuild preview" }).click();
  await expect(
    page.getByText("Mapping changed. Rebuild the preview before applying."),
  ).toHaveCount(0);
  expect((await request.get("/api/batches/" + b.id)).ok()).toBeTruthy();
});
test("later operator edit blocks the entire rollback in browser", async ({
  page,
  request,
}) => {
  const b = await apply(request, await one(request, "BLOCK-203"));
  await page.goto("/");
  await page
    .getByRole("button", { name: "Target contacts", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Edit BLOCK-203", exact: true })
    .click();
  await page.getByLabel("Edit company").fill("Protected later edit");
  await page.getByLabel("Edit reason").fill("Keep this later manual change");
  await page.getByRole("button", { name: "Save target change" }).click();
  await expect(
    page.getByText("Protected later edit", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Import workspace", exact: true })
    .click();
  await page
    .locator(".batch-item")
    .filter({ hasText: "BLOCK-203.csv" })
    .click();
  await page
    .getByLabel("Rollback reason")
    .fill("Attempt a rollback after a later edit");
  await page
    .getByRole("button", { name: "Review rollback", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm rollback", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("No rows were reverted");
  expect(
    (await state(request)).contacts.find(
      (x: any) => x.external_id === "BLOCK-203",
    ).company,
  ).toBe("Protected later edit");
  expect((await request.get("/api/batches/" + b.id)).ok()).toBeTruthy();
});
test("stale preview refuses writes and can be rebuilt", async ({
  page,
  request,
}) => {
  const b = await one(request, "STALE-204");
  await apply(request, await one(request, "CHANGE-205"));
  await page.goto("/");
  await page
    .locator(".batch-item")
    .filter({ hasText: "STALE-204.csv" })
    .click();
  await page
    .getByLabel("Review reason", { exact: true })
    .fill("Review the original plan against target");
  await page.getByRole("button", { name: "Apply reviewed plan" }).click();
  await expect(page.getByRole("alert")).toContainText("Rebuild the preview");
  await page.getByRole("button", { name: "Rebuild preview" }).click();
  await expect(page.getByRole("status")).toContainText("Preview built");
  const p = await (await request.get("/api/batches/" + b.id)).json();
  expect(p.plan_hash).not.toBe(b.plan_hash);
});
test("mutation without local CSRF token is refused", async ({ request }) => {
  const r = await request.post("/api/batches/sample", { data: {} });
  expect(r.status()).toBe(403);
});
test("foreign origin is refused even with a current token", async ({
  request,
}) => {
  const s = await state(request);
  expect(
    (
      await request.post("/api/batches/sample", {
        headers: { "X-CSRF-Token": s.csrf, Origin: "https://example.invalid" },
        data: {},
      })
    ).status(),
  ).toBe(403);
});
test("invalid and oversized sources never become stored batches", async ({
  request,
}) => {
  const s = await state(request);
  for (const data of [
    "a,a,c\n1,2,3",
    "a,b,c\n1,2",
    Buffer.alloc(2 * 1024 * 1024 + 1),
  ]) {
    const r = await request.post("/api/batches?name=bad.csv", {
      headers: {
        "X-CSRF-Token": s.csrf,
        "Content-Type": "application/octet-stream",
      },
      data,
    });
    expect(r.status()).toBeGreaterThanOrEqual(400);
  }
  expect((await state(request)).batches.length).toBe(s.batches.length);
});
test("concurrent HTTP apply reuses one receipt", async ({ request }) => {
  const b = await one(request, "HTTP-206");
  const p = "/api/batches/" + b.id + "/apply";
  const input = {
    planHash: b.plan_hash,
    note: "Concurrent review request",
    acceptQuarantine: true,
  };
  const rs = await Promise.all([
    post(request, p, input),
    post(request, p, input),
  ]);
  expect(rs.map((r) => r.status())).toEqual([200, 200]);
  const detail = await (await request.get("/api/batches/" + b.id)).json();
  expect(detail.events.filter((e: any) => e.kind === "applied")).toHaveLength(
    1,
  );
  await rollback(request, b);
});
test("evidence contains source/decisions but no token or database credential", async ({
  request,
}) => {
  const b = await one(request, "EVID-207");
  const r = await request.get("/api/batches/" + b.id + "/evidence");
  const text = await r.text();
  const s = await state(request);
  expect(text).not.toContain(s.csrf);
  expect(text).not.toMatch(/ROWPORT_DB_PASSWORD|connectionString/);
  expect(JSON.parse(text).batch.plan.total).toBe(1);
});
test("source text is escaped as text in the browser", async ({
  page,
  request,
}) => {
  const s = await state(request);
  const r = await request.post("/api/batches?name=text.csv", {
    headers: { "X-CSRF-Token": s.csrf },
    data: "external_id,full_name,email,company\nTEXT-208,Casey Example,text208@example.invalid,<img src=x onerror=alert(1)>",
  });
  expect(r.status()).toBe(201);
  await page.goto("/");
  await page.locator(".batch-item").filter({ hasText: "text.csv" }).click();
  await expect(page.locator(".source-preview")).toContainText(
    "<img src=x onerror=alert(1)>",
  );
  await expect(page.locator(".source-preview img")).toHaveCount(0);
});
test("keyboard can focus navigation and mapping fields", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.locator(".brand")).toBeFocused();
  await page.getByRole("button", { name: "How it works", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Reference boundary" }),
  ).toBeVisible();
});
for (const width of [1440, 768, 390, 320])
  test(
    "workspace and target fit " + width + "px viewport",
    async ({ page, request }) => {
      const b = await one(request, "VIEW-" + width);
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/");
      await page
        .locator(".batch-item")
        .filter({ hasText: "VIEW-" + width + ".csv" })
        .click();
      await expect(
        page.getByRole("heading", { name: "Dry-run decisions" }),
      ).toBeVisible();
      for (const view of [
        "Import workspace",
        "Target contacts",
        "How it works",
      ]) {
        await page.getByRole("button", { name: view, exact: true }).click();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        ).toBeTruthy();
      }
      expect(b.status).toBe("planned");
    },
  );
