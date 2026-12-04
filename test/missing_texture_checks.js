// Missing textures (page, Chromium): a model that names a picture file which was not dropped with it must say so at import,
// naming the file, and let the person add it before painting (Reddit feedback, Joel 3 Dec: it used to fail quietly).
//   node test/missing_texture_checks.js     BREAK=<name>: each must fail.   nowarn: the page never asks for missing files
// Model: a small .gltf (a square with its picture in a separate skin_colour.png), opened without the picture, then with it.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), B = process.env.BREAK || "";
const BREAKS = { nowarn: ["index.html", "if (!map[k] && nm) missing.set(k, nm);", ""] };
let fails = 0; function check(name, ok, info) { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
function gltf() {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const buf = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(uv.buffer), Buffer.from(idx.buffer)]);
  return JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ uri: "skin_colour.png" }],
    buffers: [{ byteLength: buf.length, uri: "data:application/octet-stream;base64," + buf.toString("base64") }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 48, target: 34962 }, { buffer: 0, byteOffset: 48, byteLength: 32, target: 34962 }, { buffer: 0, byteOffset: 80, byteLength: 12, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5126, count: 4, type: "VEC2" }, { bufferView: 2, componentType: 5123, count: 6, type: "SCALAR" }] });
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meshshears-misstex-"));
  fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B) { const br = BREAKS[B]; if (!br) throw new Error("unknown BREAK " + B); const f = path.join(tmp, br[0]), s = fs.readFileSync(f, "utf8"); if (!s.includes(br[1])) throw new Error("BREAK " + B + " not found"); fs.writeFileSync(f, s.replace(br[1], br[2])); }
  const model = path.join(tmp, "Square_model.gltf"), pic = path.join(tmp, "skin_colour.png"); fs.writeFileSync(model, gltf()); fs.writeFileSync(pic, PNG);
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] }), pg = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.route("http://meshshears.test/**", r => { const f = path.join(tmp, decodeURIComponent(new URL(r.request().url()).pathname));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: "" });
    r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "content-type": TYPES[path.extname(f)] || "application/octet-stream" } }); });
  await pg.goto("http://meshshears.test/index.html"); await pg.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await pg.waitForFunction(() => window.CutPage && window.CutPage.ready, null, { timeout: 30000 });
  await pg.evaluate(() => { const g = document.getElementById("guide"); if (g) g.hidden = true; });
  // 1. only the model: the page names the picture file and waits
  await pg.setInputFiles("#modelInput", [model]);
  const shown = await pg.waitForSelector("#missingTex:not([hidden])", { timeout: 15000 }).then(() => true, () => false);
  const listed = shown ? await pg.$$eval("#missingList li", l => l.map(x => x.textContent)) : [];
  check("warn: opening the model without its picture names skin_colour.png (break nowarn)", shown && listed.length === 1 && listed[0] === "skin_colour.png", JSON.stringify(listed));
  const waiting = await pg.evaluate(() => !(window.__meshshears.S.fig && window.__meshshears.S.fig.source));
  check("wait: nothing is opened for painting until the person chooses", shown && waiting);
  // 2. Add the files: the picture goes in, the warning goes, the model opens with its picture
  if (shown) { const fc = pg.waitForEvent("filechooser"); await pg.click("#missingAdd"); (await fc).setFiles([pic]); }
  const opened = await pg.waitForFunction(() => window.__meshshears.S.fig && window.__meshshears.S.fig.name === "Square_model" && window.__meshshears.S.nFaces === 2, null, { timeout: 30000 }).then(() => true, () => false);
  const gone = await pg.evaluate(() => document.getElementById("missingTex").hidden);
  check("add: with the picture added the warning closes and the model opens (2 faces)", opened && gone);
  // 3. a model with all its files raises no warning
  await pg.setInputFiles("#modelInput", [model, pic]);
  await pg.waitForTimeout(1500);
  const quiet = await pg.evaluate(() => document.getElementById("missingTex").hidden);
  check("quiet: a model dropped with its picture raises no warning", quiet);
  // 4. Open anyway goes on without it
  await pg.setInputFiles("#modelInput", [model]);
  await pg.waitForSelector("#missingTex:not([hidden])", { timeout: 15000 }).catch(() => {});
  if (await pg.isVisible("#missingSkip")) await pg.click("#missingSkip");
  const skipped = await pg.waitForFunction(() => document.getElementById("missingTex").hidden && window.__meshshears.S.nFaces === 2, null, { timeout: 15000 }).then(() => true, () => false);
  check("anyway: \"Open anyway\" opens the model without the picture", skipped);
  check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close(); console.log(fails ? fails + " missing-texture check(s) FAILED" + (B ? " (BREAK=" + B + ")" : "") : "all missing-texture checks pass" + (B ? " (BREAK=" + B + ")" : "")); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
