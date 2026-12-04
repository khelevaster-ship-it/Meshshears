// Label names (page, Chromium, opened from disk): each label's name box suggests the names MeshTailor knows as you type,
// with a scrollable list, and a new label is ready to type into.   node test/label_checks.js   BREAK=<name>: each must fail.
//   labelsuggest: the name box is a plain text box (no suggestions)   labelfocus: a new label is not ready to type into
//   heldlabels: the held items (labels.js: Sword, Cup...) and Handle are not offered
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), B = process.env.BREAK || "";
const BREAKS = {
  labelsuggest: ["index.html", "isCut && !S.noLabelSuggest) {", "false) {"],
  labelfocus: ["index.html", "if (inp) { inp.focus(); inp.select(); }", "if (inp) {}"],
  // the held items and Handle are not offered (the worn names only, as before the shared labels)
  heldlabels: ["index.html", "S.noHeldLabels ? [] :", "true ? [] :"],
};
let fails = 0; function check(name, ok, info) { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
// a plain test model: a tall box and a wider short box round its middle
function boxObj() { const L = [], box = (nm, x0, x1, y0, y1, z0, z1, base) => { L.push("o " + nm); for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) L.push("v " + x + " " + y + " " + z);
    for (const q of [[1, 2, 4, 3], [5, 7, 8, 6], [1, 5, 6, 2], [3, 4, 8, 7], [1, 3, 7, 5], [2, 6, 8, 4]]) L.push("f " + q.map(i => i + base).join(" ")); };
  box("body", -0.15, 0.15, 0, 1.75, -0.1, 0.1, 0); box("tunic", -0.2, 0.2, 0.8, 1.45, -0.14, 0.14, 8); return L.join("\n") + "\n"; }
// the names MeshTailor's fit core reads (fit_core.js GARMENT_RULES and NAME_RULES); every one must be offered
const MESHTAILOR = ["Tunic", "Shirt", "Dress", "Toga", "Belt", "Sash", "Footwear", "Boots", "Strap", "Pelt", "Cape", "Knife", "Pouch", "Bag"];
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meshshears-labels-"));
  fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B) { const br = BREAKS[B]; if (!br) throw new Error("unknown BREAK " + B); const f = path.join(tmp, br[0]), s = fs.readFileSync(f, "utf8"); if (!s.includes(br[1])) throw new Error("BREAK " + B + " not found"); fs.writeFileSync(f, s.replace(br[1], br[2])); }
  const model = path.join(tmp, "boxes.obj"); fs.writeFileSync(model, boxObj());
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--allow-file-access-from-files"] }), pg = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.goto("file://" + path.join(tmp, "index.html")); await pg.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await pg.setInputFiles("#modelInput", model);
  await pg.waitForFunction(() => window.__meshshears && window.__meshshears.S.fig && window.__meshshears.S.nFaces > 0, null, { timeout: 60000 }); await pg.waitForTimeout(600);
  await pg.evaluate(() => { const g = document.getElementById("guide"); if (g) g.hidden = true; });
  // 1. a new label: its name box has the focus, its "Piece n" selected, and suggests from the known names
  await pg.click("#addLabel"); await pg.waitForTimeout(200);
  const r = await pg.evaluate(() => { const a = document.activeElement, dl = a && a.list, opts = dl ? Array.from(dl.options).map(o => o.value) : [];
    return { focused: !!a && /^lab-name-/.test(a.id), selected: a ? a.selectionEnd - a.selectionStart : 0, value: a ? a.value : "", list: a ? a.getAttribute("list") : null, opts }; });
  check("new: a new label's name box is ready to type into (focused, its placeholder name selected)", r.focused && r.selected === r.value.length && r.value.length > 0, JSON.stringify({ focused: r.focused, selected: r.selected, value: r.value }));
  const missing = MESHTAILOR.filter(n => !r.opts.includes(n));
  check("suggest: every label name box suggests every name MeshTailor knows (a scrollable list that narrows as you type)", r.list === "labelNames" && missing.length === 0 && r.opts.length >= 20,
    r.opts.length + " names offered" + (missing.length ? ", missing " + missing.join(", ") : ""));
  // 1b. MeshGrip's held items and Handle are offered too, each saying it is for MeshGrip (labels.js, shared by the three tools)
  { const held = ["Sword", "Dagger", "Axe", "Spear", "Staff", "Cup", "Torch", "Handle"], miss = held.filter(n => !r.opts.includes(n));
    const hint = await pg.evaluate(() => { const o = Array.from(document.getElementById("labelNames").options); return { sword: (o.find(x => x.value === "Sword") || {}).label, handle: (o.find(x => x.value === "Handle") || {}).label }; });
    check("heldlabels: the name boxes also suggest MeshGrip's held items and Handle, each saying what it is", miss.length === 0 && /held item: sword grip, for MeshGrip/.test(hint.sword || "") && /hand closes on/.test(hint.handle || ""),
      (miss.length ? "missing " + miss.join(", ") + "; " : "") + JSON.stringify(hint)); }
  // 2. a name typed is kept as the label's name (what names the piece's file)
  if (!r.focused) await pg.click("#lab-name-" + (await pg.evaluate(() => Math.max(...window.__meshshears.S.labelList.filter(l => l.id < 15).map(l => l.id)))));
  const id = await pg.evaluate(() => document.activeElement.id); await pg.keyboard.press("Control+A");
  await pg.keyboard.type("Belt"); await pg.evaluate(i => document.getElementById(i).blur(), id); await pg.waitForTimeout(100);
  const nm = await pg.evaluate(i => { const n = +i.replace("lab-name-", ""), S = window.__meshshears.S; return S.labelList.find(l => l.id === n).name + " / " + JSON.stringify(S.labelList.map(l => l.name)) + " / " + document.getElementById(i).value; }, id);
  check("name: a picked name is the label's name", nm.startsWith("Belt "), nm);
  check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close(); console.log(fails ? fails + " label check(s) FAILED" + (B ? " (BREAK=" + B + ")" : "") : "all label checks pass" + (B ? " (BREAK=" + B + ")" : "")); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
