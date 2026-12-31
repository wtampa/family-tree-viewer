/**
 * Research-desk checks: link existing, refuse illegal links, Same person? absorb + undo,
 * extra conflict hints, and hints that never invent a given name.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseGrampsXml } from "./gramps-parse.mjs";
import { applyEdit, importModel, loadModelFromDb, openDb, undoLast } from "./db.mjs";
import { dispatchEdit } from "./edit.mjs";
import { computeHints } from "./hints.mjs";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE database PUBLIC "-//Gramps//DTD Gramps XML 1.7.2//EN"
"http://gramps-project.org/xml/1.7.2/grampsxml.dtd">
<database xmlns="http://gramps-project.org/xml/1.7.2/">
  <header><created date="2026-01-01" version="6.0.0"/></header>
  <events>
    <event handle="_e1" change="1" id="E0001"><type>Birth</type><dateval val="1840-02-14"/></event>
    <event handle="_e2" change="1" id="E0002"><type>Birth</type><dateval val="1841-03-01"/></event>
    <event handle="_e3" change="1" id="E0003"><type>Death</type><dateval val="1900-01-01"/></event>
    <event handle="_e4" change="1" id="E0004"><type>Death</type><dateval val="1902-01-01"/></event>
    <event handle="_e5" change="1" id="E0005"><type>Birth</type><dateval val="1860-01-01"/></event>
    <event handle="_e6" change="1" id="E0006"><type>Death</type><dateval val="1859-01-01"/></event>
    <event handle="_e7" change="1" id="E0007"><type>Birth</type><dateval val="1800-01-01"/></event>
  </events>
  <people>
    <person handle="_i1" change="1" id="I0001">
      <gender>F</gender>
      <name type="Birth Name"><first>Ada</first><surname>Cruz</surname></name>
      <eventref hlink="_e1" role="Primary"/>
      <eventref hlink="_e3" role="Primary"/>
      <eventref hlink="_e4" role="Primary"/>
      <parentin hlink="_f1"/>
    </person>
    <person handle="_i2" change="1" id="I0002">
      <gender>M</gender>
      <name type="Birth Name"><first>Luis</first><surname>Cruz</surname></name>
      <parentin hlink="_f1"/>
      <parentin hlink="_f3"/>
    </person>
    <person handle="_i3" change="1" id="I0003">
      <gender>F</gender>
      <name type="Birth Name"><first>Ada</first><surname>Cruz</surname></name>
      <eventref hlink="_e2" role="Primary"/>
    </person>
    <person handle="_i4" change="1" id="I0004">
      <gender>M</gender>
      <name type="Birth Name"><surname>Cruz</surname></name>
    </person>
    <person handle="_i5" change="1" id="I0005">
      <gender>F</gender>
      <name type="Birth Name"><first>Marta</first><surname>Cruz</surname></name>
      <eventref hlink="_e6" role="Primary"/>
      <parentin hlink="_f2"/>
    </person>
    <person handle="_i6" change="1" id="I0006">
      <gender>M</gender>
      <name type="Birth Name"><first>Nilo</first><surname>Cruz</surname></name>
      <eventref hlink="_e5" role="Primary"/>
      <childof hlink="_f2"/>
      <childof hlink="_f3"/>
    </person>
    <person handle="_i7" change="1" id="I0007">
      <gender>M</gender>
      <name type="Birth Name"><first>Old</first><surname>Cruz</surname></name>
      <eventref hlink="_e7" role="Primary"/>
    </person>
  </people>
  <families>
    <family handle="_f1" change="1" id="F0001">
      <rel type="Married"/>
      <father hlink="_i2"/>
      <mother hlink="_i1"/>
    </family>
    <family handle="_f2" change="1" id="F0002">
      <rel type="Married"/>
      <mother hlink="_i5"/>
      <childref hlink="_i6"/>
    </family>
    <family handle="_f3" change="1" id="F0003">
      <rel type="Unknown"/>
      <father hlink="_i2"/>
      <childref hlink="_i6"/>
    </family>
  </families>
</database>
`;

function openFixture() {
  const parsed = parseGrampsXml(FIXTURE, { file: "desk-fixture" });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ftv-desk-"));
  const dbPath = path.join(dir, "tree.db");
  const db = openDb(dbPath);
  importModel(db, parsed, { source: "desk-fixture" });
  return { db, dir };
}

export function selftestDesk() {
  let n = 0;
  const ok = (cond, msg) => { n += 1; assert(cond, msg); };

  const { db } = openFixture();
  const linked = applyEdit(db, (ctx) => dispatchEdit("relative", {
    personId: "I0006",
    role: "father",
    existingId: "I0004",
  }, ctx), { kind: "relative", body: { personId: "I0006", role: "father", existingId: "I0004" } });
  ok(linked.id === "I0004", "link existing returns the existing id");
  ok(linked.linked === true, "link flag set");
  let model = loadModelFromDb(db);
  ok(Object.keys(model.people).length === 7, "link does not create a twin");
  ok(model.people.I0004.first === "", "link does not invent a given name");
  const fatherOfNilo = model.families[model.people.I0006.parentFamilies[0]]?.father
    || model.people.I0006.parentFamilies.map((fid) => model.families[fid]?.father).find(Boolean);
  ok(model.people.I0006.parentFamilies.some((fid) => model.families[fid]?.father === "I0004"), `Nilo father linked: ${fatherOfNilo}`);

  let refusedSelf = false;
  try {
    applyEdit(db, (ctx) => dispatchEdit("relative", { personId: "I0001", role: "spouse", existingId: "I0001" }, ctx));
  } catch (e) {
    refusedSelf = /own parent, spouse, or child/.test(e.message);
  }
  ok(refusedSelf, "refuse self link");

  let refusedDesc = false;
  try {
    applyEdit(db, (ctx) => dispatchEdit("relative", { personId: "I0002", role: "father", existingId: "I0006" }, ctx));
  } catch (e) {
    refusedDesc = /descendant/.test(e.message);
  }
  ok(refusedDesc, "refuse linking a descendant as parent");

  const created = applyEdit(db, (ctx) => dispatchEdit("relative", {
    personId: "I0002", role: "child", first: "", surname: "Cruz", gender: "U",
  }, ctx));
  model = loadModelFromDb(db);
  ok(model.people[created.id]?.first === "", "create new keeps a blank given name");

  const hintsBefore = computeHints(loadModelFromDb(db), { homeId: "I0001" });
  ok(hintsBefore.some((h) => h.type === "duplicate" && ((h.personId === "I0001" && h.otherId === "I0003") || (h.personId === "I0003" && h.otherId === "I0001"))), "duplicate hint for two Ada Cruz records");
  ok(hintsBefore.some((h) => h.key === "death-years" || h.id?.includes("death-years")), "two death years");
  ok(hintsBefore.some((h) => String(h.id).includes("mother-died-before")), "mother died before child birth");
  ok(hintsBefore.some((h) => String(h.id).includes("two-parent-families")), "child in two parent families");
  ok(hintsBefore.some((h) => String(h.id).includes("no-death-over-110")), "no death and older than 110");
  ok(!hintsBefore.some((h) => /invent/i.test(`${h.title} ${h.why}`)), "hints never invent a name");
  const unnamed = hintsBefore.filter((h) => h.personId === "I0004");
  ok(!unnamed.some((h) => /\b(Juan|Maria|José|Pedro)\b/.test(h.title)), "unnamed person hint does not guess a given name");

  const skipped = computeHints(loadModelFromDb(db), { homeId: "I0001", distinctPairs: ["I0001|I0003"] });
  ok(!skipped.some((h) => h.type === "duplicate" && [h.personId, h.otherId].sort().join("|") === "I0001|I0003"), "keep both suppresses the duplicate hint");

  let refusedSpouse = false;
  try {
    applyEdit(db, (ctx) => dispatchEdit("same-person", { keepId: "I0001", absorbId: "I0002" }, ctx));
  } catch (e) {
    refusedSpouse = /spouses/.test(e.message);
  }
  ok(refusedSpouse, "refuse absorbing a spouse");

  const absorbed = applyEdit(db, (ctx) => dispatchEdit("same-person", {
    keepId: "I0001",
    absorbId: "I0003",
    namesFrom: "I0001",
    genderFrom: "I0001",
    vitals: { birth: "E0001", death: "E0003", burial: null, baptism: null },
    eventIds: [],
    citationIds: [],
    noteIds: [],
    mediaIds: [],
  }, ctx), { kind: "same-person", body: { keepId: "I0001", absorbId: "I0003" } });
  ok(absorbed.keepId === "I0001", "kept id survives");
  model = loadModelFromDb(db);
  ok(model.people.I0001, "kept person remains");
  ok(!model.people.I0003, "absorbed person removed");
  const afterHints = computeHints(model, { homeId: "I0001" });
  ok(!afterHints.some((h) => h.type === "duplicate" && (h.otherId === "I0003" || h.personId === "I0003")), "duplicate hint gone after absorb");

  const undone = undoLast(db);
  ok(undone.ok, "undo absorb");
  model = loadModelFromDb(db);
  ok(model.people.I0001 && model.people.I0003, "undo restores both IDs");

  db.close();
  return { ok: true, tests: n };
}
