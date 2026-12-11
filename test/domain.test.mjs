import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  readCsv,
  makePlan,
  mappingFor,
  normalize,
  csvExport,
  sha,
} from "../server/domain.mjs";
const mapping = {
  external_id: "external_id",
  full_name: "full_name",
  email: "email",
  company: "company",
};
const target = [
  {
    id: "a",
    external_id: "C-100",
    full_name: "Morgan Lee",
    email: "morgan@example.invalid",
    company: "Northstar",
    rev: 1,
  },
  {
    id: "b",
    external_id: "C-101",
    full_name: "Avery Stone",
    email: "avery@example.invalid",
    company: "Seabrook",
    rev: 1,
  },
  {
    id: "c",
    external_id: "C-199",
    full_name: "Blair Reed",
    email: "blair@example.invalid",
    company: "Bluebridge",
    rev: 1,
  },
];
const csv = (s) => readCsv(Buffer.from(s));
test("fixture decisions account for every source record without modifying inputs", () => {
  const source = readCsv(readFileSync("fixtures/contacts.csv"));
  const before = JSON.stringify({ source, target });
  const p = makePlan(source, mapping, target, 1);
  assert.deepEqual(p.counts, {
    create: 2,
    update: 1,
    unchanged: 1,
    quarantine: 4,
  });
  assert.equal(
    p.rows.reduce((n, r) => n + (r.kind !== "quarantine"), 0),
    4,
  );
  assert.equal(JSON.stringify({ source, target }), before);
  assert.equal(p.total, 8);
});
test("UTF-8 BOM, commas, escaped quotes and multiline fields preserve source text", () => {
  const x = csv(
    '\ufeffid,name,email\r\n1,"Casey, ""C""\nExample",c@example.invalid\r\n',
  );
  assert.deepEqual(x.headers, ["id", "name", "email"]);
  assert.equal(x.rows[0][1], 'Casey, "C"\nExample');
});
test("invalid UTF-8, NUL and malformed CSV are refused", () => {
  for (const b of [
    Buffer.from([0xff]),
    Buffer.from("a,b,c\n1,2,\0"),
    Buffer.from("a,b,c\n1,2"),
    Buffer.from('a,b,c\n1,"open,3'),
  ])
    assert.throws(() => readCsv(b));
});
test("duplicate/empty headers, oversized and excessive rows are refused", () => {
  for (const s of [
    "a,a,c\n1,2,3",
    "a,,c\n1,2,3",
    "a,b,c",
    "a,b,c\n" + "1,2,3\n".repeat(1001),
  ])
    assert.throws(() => csv(s));
  assert.throws(() => readCsv(Buffer.alloc(2 * 1024 * 1024 + 1)));
});
test("mapping requires distinct real columns and explicit optional-company policy", () => {
  assert.throws(() =>
    mappingFor({ ...mapping, email: "missing" }, Object.keys(mapping)),
  );
  assert.throws(() =>
    mappingFor({ ...mapping, email: "full_name" }, Object.keys(mapping)),
  );
  assert.equal(
    mappingFor({ ...mapping, company: null }, Object.keys(mapping)).company,
    null,
  );
});
test("all duplicate source IDs and case-normalized emails are quarantined", () => {
  const p = makePlan(
    csv(
      "external_id,full_name,email,company\nX,Name One,A@example.invalid,A\nX,Name Two,b@example.invalid,B\nY,Name Three,a@example.invalid,C",
    ),
    mapping,
    [],
    1,
  );
  assert.equal(p.counts.quarantine, 3);
  assert.ok(p.rows[0].reasons.some((r) => r.includes("Repeated external ID")));
  assert.ok(p.rows[2].reasons.some((r) => r.includes("Repeated email")));
});
test("unmapped company preserves target and mapped blank explicitly clears it", () => {
  const s = csv(
    "external_id,full_name,email,company\nC-100,Morgan Lee,morgan@example.invalid,",
  );
  assert.equal(
    makePlan(s, { ...mapping, company: null }, target, 1).rows[0].kind,
    "unchanged",
  );
  assert.equal(makePlan(s, mapping, target, 1).rows[0].after.company, "");
});
test("normalization is deterministic and validation catches invalid IDs/emails", () => {
  const n = normalize({
    external_id: " X ",
    full_name: "Zoe\u0308  Example",
    email: " A@EXAMPLE.INVALID ",
    company: null,
  });
  assert.equal(n.value.full_name, "Zoë Example");
  assert.equal(n.value.email, "a@example.invalid");
  assert.equal(n.value.company, null);
  assert.deepEqual(n.reasons, []);
  assert.equal(
    normalize({ external_id: "../", full_name: "x", email: "bad", company: "" })
      .reasons.length,
    3,
  );
});
test("CSV exports quote values and neutralize spreadsheet formula prefixes", () => {
  const result = csvExport([
    ["=1+1", "+1", "-1", "@SUM(A1)", "\tcmd", 'a"b,c'],
  ]);
  assert.deepEqual(csv(result.replace(/\r\n$/, "") + "\r\n" + result).rows[0], [
    "'=1+1",
    "'+1",
    "'-1",
    "'@SUM(A1)",
    "'\tcmd",
    'a"b,c',
  ]);
  assert.equal(
    sha(Buffer.from("abc")),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});
