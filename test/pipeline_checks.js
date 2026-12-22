// The file for the next tool (page, Chromium, opened from disk), and the files the tools share.
// Both the export and Send to hold pipeline.json: which file has all the pieces, their names, the paint. What is sent leaves
// out the one-file-a-piece copies, which the file with all of them holds already.
//   node test/pipeline_checks.js   BREAK=<name>: each must fail.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), W = {}; new Function("window", "module", fs.readFileSync(path.join(DIR, "pipeline_core.js"), "utf8"))(W, undefined); const P = W.PipelineCore;   // as the page has it (its reader of figures is not here: a file of pieces has no figure)
const B = process.env.BREAK || "";
const BREAKS = {
  shareddrift: null,                                                                         // a shared file changed here (in memory)
  nomanifest: ["const r = await buildExportFiles(), names = r.names, files = withPipeline(r);", "const r = await buildExportFiles(), names = r.names, files = r.files;"],   // the export says nothing about itself
  sendall: ["withPipeline(r, true)", "withPipeline(r)"],                                     // every piece goes twice
  countname: [".replace(/ \\([\\d,.\\s]+\\)$/, \"\")", ""],                                  // the pieces' names carry their face counts
  sendearly: ["save: (b, n) => offerFile(n, new Blob([b], { type: \"application/zip\" })) });", "save: (b, n) => offerFile(n, new Blob([b], { type: \"application/zip\" })) }); Suite.canSend(true);"],   // Send to is there with no model open
};
module.exports = { BREAKS }; if (require.main !== module) return;
let pass = 0, fails = 0; function check(name, ok, info) { if (ok) pass++; else fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
function unzip(u8) { const o = {}; let at = 0; while (at + 30 < u8.length && u8.readUInt32LE(at) === 0x04034b50) { const n = u8.readUInt16LE(at + 26), x = u8.readUInt16LE(at + 28), sz = u8.readUInt32LE(at + 18), d = at + 30 + n + x; o[u8.slice(at + 30, at + 30 + n).toString()] = new Uint8Array(u8.slice(d, d + sz)); at = d + sz; } return o; }
(async () => {
  { const pins = fs.readFileSync(path.join(__dirname, "shared_pins.txt"), "utf8").split("\n").filter(l => l && !l.startsWith("#")).map(l => l.split(/\s+/)), bad = pins.filter(([sha, f]) => { let b = fs.readFileSync(path.join(DIR, f)); if (B === "shareddrift" && f === "suite.js") b = Buffer.concat([b, Buffer.from(" ")]); return crypto.createHash("sha256").update(b).digest("hex") !== sha; }).map(p => p[1]);
    check("every file shared with the other tools matches its pin", !bad.length && pins.length > 15, bad.join() || pins.length + " files"); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shears-pipe-")); fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B && B !== "shareddrift") { const br = BREAKS[B], f = path.join(tmp, "index.html"), s = fs.readFileSync(f, "utf8"); if (!br || !s.includes(br[0])) throw new Error("BREAK " + B + " no longer matches"); fs.writeFileSync(f, s.replace(br[0], () => br[1])); }
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--allow-file-access-from-files"] });
  try {
    const pg = await (await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true })).newPage(), errs = []; pg.on("pageerror", e => errs.push(e.message)); await pg.goto("file://" + path.join(tmp, "index.html")); await pg.waitForTimeout(500);
    check("there is nothing to send before a model is open", await pg.isDisabled("#sendTo"));
    await pg.evaluate(() => { const g = document.getElementById("guide"); if (g) g.hidden = true; document.getElementById("loadTestModel").click(); }); await pg.waitForFunction(() => window.__meshshears.S.fig && window.__meshshears.S.nFaces > 0 && !document.getElementById("sendTo").disabled, null, { timeout: 60000 }).catch(() => {});
    const take = async press => { const [d] = await Promise.all([pg.waitForEvent("download", { timeout: 60000 }), press()]); return unzip(fs.readFileSync(await d.path())); };
    const sent = await take(async () => { await pg.click("#sendTo"); if (await pg.isVisible("#sendList")) await pg.click('[data-to="meshtailor"]'); }), r = P.read(sent), m = r.manifest || {}, list = (m.pieces && m.pieces.list) || [];
    check("Send to makes a file the other tools can read, with Cut ticked and no figure yet", r.ok && !!r.manifest && r.figure === null && m.steps.map(s => s.id).join() === "cut", r.say && String(r.say));
    check("... it names the file with all the pieces, the paint, and every piece by its plain name", !!m.pieces && !!sent[m.pieces.path] && !!sent[m.pieces.paint] && list.includes("Tunic") && list.length > 5 && !list.some(n => /\(/.test(n)), list.join(", "));
    const all = m.pieces && sent[m.pieces.path], js = all && JSON.parse(Buffer.from(all.slice(20, 20 + Buffer.from(all).readUInt32LE(12))).toString()); check("... those are the pieces in that file", !!js && list.every(n => js.nodes.some(q => q.name === n || (q.name || "").replace(/ \([\d,.\s]+\)$/, "") === n)), js && js.nodes.map(q => q.name).join(", ").slice(0, 200));
    check("... and no piece is sent twice", Object.keys(sent).filter(n => /\.glb$/i.test(n)).length === 1, Object.keys(sent).join(", "));
    const saved = await take(() => pg.evaluate(() => document.getElementById("exportPieces").click())), q = P.read(saved);
    check("the export holds the same, with each piece as its own file as before", q.ok && !!q.manifest && JSON.stringify(q.manifest) === JSON.stringify(m) && Object.keys(saved).filter(n => /\.glb$/i.test(n)).length > 6, Object.keys(saved).length + " files");
    check("no page errors", !errs.length, errs.join(" | "));
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(pass + " pass, " + fails + " fail"); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
