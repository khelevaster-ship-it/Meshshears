// Fuse (page, Chromium): the selected label's cloth becomes part of another label, so the two leave as one piece
// (Joel 2 Dec: "press the fuse button in meshshears to fuse the shoulderpad to the strap").   node test/fuse_checks.js
//   BREAK=<name>: each must fail.   nofuse: the Fuse button does nothing
// On the test model (Tobb): Shoulder pelt fused into Strap. The pelt's faces all become strap faces, the export has no pelt
// piece and the strap halves (cut in two where they go under the pelt) leave joined through it as one piece; Undo takes it back.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), B = process.env.BREAK || "";
const BREAKS = { nofuse: ["index.html", "if (S.noFuse || S.layer !== \"cut\"", "if (true || S.layer !== \"cut\""] };
let fails = 0; function check(name, ok, info) { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meshshears-fuse-"));
  fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B) { const br = BREAKS[B]; if (!br) throw new Error("unknown BREAK " + B); const f = path.join(tmp, br[0]), s = fs.readFileSync(f, "utf8"); if (!s.includes(br[1])) throw new Error("BREAK " + B + " not found"); fs.writeFileSync(f, s.replace(br[1], br[2])); }
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] }), pg = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route("http://meshshears.test/**", r => { const f = path.join(tmp, decodeURIComponent(new URL(r.request().url()).pathname));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: "" });
    r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } }); });
  await pg.goto("http://meshshears.test/index.html"); await pg.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await pg.waitForFunction(() => window.CutPage && window.CutPage.ready, null, { timeout: 30000 });
  await pg.evaluate(() => { const g = document.getElementById("guide"); if (g) g.hidden = true; });
  await pg.click("#emptyTest");
  await pg.waitForFunction(() => window.__meshshears && window.__meshshears.S.figId === "TOBB" && window.__meshshears.S.nFaces > 0, null, { timeout: 60000 }); await pg.waitForTimeout(500);
  const ids = await pg.evaluate(() => { const L = window.__meshshears.S.layers.cut.list; return { pelt: L.find(l => /pelt/i.test(l.name)).id, strap: L.find(l => /strap/i.test(l.name)).id }; });
  const counts = () => pg.evaluate(() => { const c = {}, L = window.__meshshears.S.layers.cut.labels; for (let i = 0; i < L.length; i++) c[L[i]] = (c[L[i]] || 0) + 1; return c; });
  const names = () => pg.evaluate(async () => (await window.__meshshears.buildExportFiles()).names.map(n => n.replace(/ \([\d,]+\)$/, "")));
  const c0 = await counts(), n0 = await names();
  // as a person does it: the pelt's row, then Strap in the Fuse box, then Fuse
  await pg.click(".lab[data-id=\"" + ids.pelt + "\"] .count"); await pg.selectOption("#fuseInto", String(ids.strap));
  const label = await pg.textContent("#fuseText"); await pg.click("#fuse"); await pg.waitForTimeout(400);
  const c1 = await counts(), n1 = await names();
  check("fuse: the pelt's cloth all becomes the strap's (break nofuse: nothing changes)", !c1[ids.pelt] && c1[ids.strap] === c0[ids.strap] + c0[ids.pelt],
    "\"" + label.trim() + "\"; strap " + c0[ids.strap] + " + pelt " + c0[ids.pelt] + " -> strap " + c1[ids.strap] + ", pelt " + (c1[ids.pelt] || 0));
  const sp0 = n0.filter(n => /strap/i.test(n)), sp1 = n1.filter(n => /strap/i.test(n));
  check("one piece: the export has no pelt piece, and the strap halves leave joined through the pelt as one piece", !n1.some(n => /pelt/i.test(n)) && sp1.length === 1 && sp0.length >= 2,
    "before: " + n0.join(", ") + "; after: " + n1.join(", "));
  if (await pg.isEnabled("#undo")) await pg.click("#undo"); await pg.waitForTimeout(300); const c2 = await counts();
  check("undo: one Undo takes the fuse back", c2[ids.pelt] === c0[ids.pelt] && c2[ids.strap] === c0[ids.strap], "pelt " + c2[ids.pelt] + ", strap " + c2[ids.strap]);
  check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close(); console.log(fails ? fails + " fuse check(s) FAILED" + (B ? " (BREAK=" + B + ")" : "") : "all fuse checks pass" + (B ? " (BREAK=" + B + ")" : "")); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
