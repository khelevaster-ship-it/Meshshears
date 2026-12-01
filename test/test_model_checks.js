// The test model (page, Chromium): "Load the test model" opens Tobb, a Meshy model from our game, already painted into
// his pieces, from data/TOBB.   node test/test_model_checks.js   BREAK=<name>: each must fail.
//   testbutton: the button does nothing   testpaint: Tobb opens unpainted (his paint file left out)
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), B = process.env.BREAK || "";
const BREAKS = {
  testbutton: ["index.html", '$("emptyTest").addEventListener("click", loadTestModel);', ""],
};
let fails = 0; function check(name, ok, info) { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
// Tobb's paint as painted on the Paint to Cut page (faces per label: unpainted, tunic, pelt, strap, belt, knife, boots, underwear, remove)
const PAINT = { 0: 37128, 1: 119427, 2: 13750, 3: 7466, 4: 8322, 5: 11710, 6: 65697, 7: 6052, 15: 60448 };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meshshears-testmodel-"));
  fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B === "testpaint") fs.writeFileSync(path.join(tmp, "data/TOBB/cloth_init.u8"), new Uint8Array(330000));
  else if (B) { const br = BREAKS[B]; if (!br) throw new Error("unknown BREAK " + B); const f = path.join(tmp, br[0]), s = fs.readFileSync(f, "utf8"); if (!s.includes(br[1])) throw new Error("BREAK " + B + " not found"); fs.writeFileSync(f, s.replace(br[1], br[2])); }
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] }), pg = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  // served as the website serves it (the page fetches its data files, which a page opened from disk cannot)
  await pg.route("http://meshshears.test/**", r => { const f = path.join(tmp, decodeURIComponent(new URL(r.request().url()).pathname));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: "" });
    r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } }); });
  await pg.goto("http://meshshears.test/index.html"); await pg.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await pg.waitForFunction(() => window.CutPage && window.CutPage.ready, null, { timeout: 30000 });
  await pg.evaluate(() => { const g = document.getElementById("guide"); if (g) g.hidden = true; });
  // 1. the empty page offers the test model, and the button opens Tobb
  const offered = await pg.isVisible("#emptyTest"), inMenu = await pg.evaluate(() => !!document.getElementById("loadTestModel"));
  if (offered) await pg.click("#emptyTest");
  const opened = await pg.waitForFunction(() => window.__meshshears && window.__meshshears.S.fig && window.__meshshears.S.figId === "TOBB" && window.__meshshears.S.nFaces > 0, null, { timeout: 60000 }).then(() => true, () => false);
  const st = opened ? await pg.evaluate(() => ({ faces: window.__meshshears.S.nFaces, name: window.__meshshears.S.fig.name, pick: document.getElementById("figure").value })) : {};
  check("button: the empty page and the File menu offer \"Load the test model\", and it opens Tobb (330,000 faces) (break testbutton)", offered && inMenu && opened && st.faces === 330000 && st.pick === "TOBB", JSON.stringify(st));
  // 2. he opens with his paint: every label's face count as painted on the Paint to Cut page
  const got = opened ? await pg.evaluate(() => { const c = {}, L = window.__meshshears.S.layers.cut.labels; for (let i = 0; i < L.length; i++) c[L[i]] = (c[L[i]] || 0) + 1; return c; }) : {};
  const off = Object.keys(PAINT).filter(k => got[k] !== PAINT[k]);
  check("paint: Tobb opens painted into tunic, pelt, strap, belt, knife, boots and underwear, every face as painted (break testpaint)", opened && off.length === 0, off.length ? "differs at labels " + off.join(", ") + ": " + JSON.stringify(got) : "");
  check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close(); console.log(fails ? fails + " test model check(s) FAILED" + (B ? " (BREAK=" + B + ")" : "") : "all test model checks pass" + (B ? " (BREAK=" + B + ")" : "")); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
