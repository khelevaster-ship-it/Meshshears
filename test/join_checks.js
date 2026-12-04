// Keep joined checks (page, Chromium, opened from disk): pieces that touch are found, kept with the paint, and parts of
// one label that do not touch become pieces of their own.   node test/join_checks.js   BREAK=<name>: each must fail.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), B = process.env.BREAK || "";
const BREAKS = {
  // touching pieces are never found
  joinfind: ["index.html", "if (e.ls.length < 2 || findJoins.off) continue;", "continue;"],
  // the ticked pairs are not kept with the paint
  joinsave: ["index.html", "S.joins = Array.isArray(d.joins) ?", "S.joins = false ?"],
  // two boots stay one piece
  joinsplit: ["index.html", "const isl = opts.noSplit ? [faces] : CutCore.splitIslands(pos, faces);", "const isl = [faces];"],
  // a Handle touching its Sword is kept joined only when ticked, as for any other pair
  handlejoin: ["index.html", "const handlePair = (a, b) => !S.noHandleJoin &&", "const handlePair = (a, b) => false &&"],
};
let fails = 0; function check(name, ok, info) { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meshshears-joins-"));
  fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B) { const br = BREAKS[B]; if (!br) throw new Error("unknown BREAK " + B); const f = path.join(tmp, br[0]), s = fs.readFileSync(f, "utf8"); if (!s.includes(br[1])) throw new Error("BREAK " + B + " not found"); fs.writeFileSync(f, s.replace(br[1], br[2])); }
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--allow-file-access-from-files"] }), pg = await browser.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.goto("file://" + path.join(tmp, "index.html")); await pg.waitForTimeout(800);
  const r = await pg.evaluate(() => {
    const C = window.CutCore;
    // two triangles sharing an edge (labels 1 and 2), and a third far away with label 1
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 9, 9, 9, 10, 9, 9, 9, 10, 9]);
    const j = C.findJoins(pos, new Uint8Array([1, 2, 1]), l => l > 0);
    const isl = C.splitIslands(pos, [0, 2], 0, 1);
    return { pairs: j.length, a: j[0] && j[0].a, b: j[0] && j[0].b, pts: j[0] && j[0].pts.length / 3, islands: isl.length, card: !!document.getElementById("joinOpts") };
  });
  check("joinfind: two pieces that share an edge are found as one touching pair, with their 2 shared points", r.pairs === 1 && r.a === 1 && r.b === 2 && r.pts === 2, JSON.stringify(r));
  check("joinsplit: the core splits parts of one label that do not touch", r.islands === 2, r.islands + " parts");
  check("card: the Keep joined card is on the page", r.card);
  // the export splits them too, and the paint keeps the ticked pairs
  // two flat 4 x 4 grids far apart (32 faces each: big enough to be pieces, not specks)
  const V = [], F = []; for (const [ox, oz] of [[0, 0], [90, 90]]) { const b0 = V.length; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) V.push("v " + (ox + i * 3) + " " + (j * 3) + " " + oz);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const a = b0 + i * 5 + j + 1, c = a + 5; F.push("f " + a + " " + c + " " + (a + 1), "f " + c + " " + (c + 1) + " " + (a + 1)); } }
  const obj = "o a\n" + V.join("\n") + "\n" + F.join("\n") + "\n";
  fs.writeFileSync(path.join(tmp, "tri.obj"), obj);
  await pg.setInputFiles("#modelInput", path.join(tmp, "tri.obj"));
  await pg.waitForFunction(() => window.__meshshears && window.__meshshears.S.nFaces === 64, null, { timeout: 60000 }); await pg.waitForTimeout(300);
  const s = await pg.evaluate(() => { const M = window.__meshshears, S = M.S; S.joins = [[1, 2]]; const d = JSON.parse(JSON.stringify(M.paintData())); S.joins = []; M.applyPaintData(d, true); return S.joins; });
  check("joinsave: ticked pairs are kept with the paint and come back", JSON.stringify(s) === "[[1,2]]", JSON.stringify(s));
  const ex = await pg.evaluate(async () => { const S = window.__meshshears.S, L = S.layers.cut; L.labels.fill(1);
    try { const out = await window.__meshshears.buildExportFiles(); return out.names; } catch (e) { return "error " + e.message; } });
  check("joinsplit: the export makes a separate piece of each part of a label that does not touch", Array.isArray(ex) && ex.length === 2 && ex.every(n => / [12] \(32\)$/.test(n)), JSON.stringify(ex));
  // a Handle painted on a Sword is always kept joined to it, ticked or not (labels.js: MeshGrip gets the two as one item and
  // knows where the hand goes); its tick box is shown ticked and fixed; a Belt touching nothing gets no join
  const hj = await pg.evaluate(async () => { const M = window.__meshshears, S = M.S, L = S.layers.cut;
    const set = (id, name) => { let e = L.list.find(l => l.id === id); if (!e) { e = { id, name, color: "#888888" }; L.list.push(e); } e.name = name; };
    set(1, "Sword"); set(2, "Handle"); set(3, "Belt"); S.joins = [];
    for (let f = 0; f < 64; f++) L.labels[f] = f < 16 ? 1 : f < 32 ? 2 : 3;
    const out = await M.buildExportFiles(), jf = out.files.find(f => /\.joins\.json$/.test(f.name)), j = jf ? JSON.parse(new TextDecoder().decode(jf.data)) : null;
    document.getElementById("joinOpts").open = true; document.getElementById("joinLook").click();
    const rows = Array.from(document.querySelectorAll("#joinList .joinRow")).map(r => ({ text: r.textContent.trim(), on: r.querySelector("input").checked, fixed: r.querySelector("input").disabled }));
    return { pairs: j ? j.joins.map(x => x.a + "+" + x.b) : [], rows }; });
  const hrow = hj.rows.find(r => /Sword/.test(r.text) && /Handle/.test(r.text));
  check("handlejoin: a Handle painted on a Sword is kept joined to it with nothing ticked, and its box shows ticked and fixed", hj.pairs.length === 1 && /Sword/.test(hj.pairs[0]) && /Handle/.test(hj.pairs[0]) && !!hrow && hrow.on && hrow.fixed,
    JSON.stringify(hj));
  check("noerrors: no page errors", errs.filter(e => !/figures\.json|ServiceWorker/.test(e)).length === 0, errs.slice(0, 2).join(" | "));
  await browser.close();
  console.log(fails ? fails + " join checks FAILED" : "all join checks pass"); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
