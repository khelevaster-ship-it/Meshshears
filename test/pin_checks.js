// Pin notes checks (page, Chromium, opened from disk): numbered pins with a note each, handed to an AI helper,
// without changing any control the tool already has.   node test/pin_checks.js   (needs Playwright with Chromium)
//   BREAK=<name> copies the tool with one part broken on purpose; each must fail its check.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { chromium } = require("playwright");
const DIR = path.join(__dirname, ".."), B = process.env.BREAK || "";
const BREAKS = {
  // the click never reaches the pins
  pindrop: ["index.html", "if (pinNotes && !S.noPinNotes && pinNotes.active())", "if (false)"],
  // the pins take every button, so right drag no longer turns the view while the button is on
  pinsteal: ["index.html", "    if (e.pointerType === \"touch\") {\n      if (pointers.size === 2)", "    if (pinNotes && pinNotes.tryDrop(e.clientX, e.clientY)) { drag = { kind: \"none\" }; return; }\n    if (e.pointerType === \"touch\") {\n      if (pointers.size === 2)"],
  // the pins are not kept with the paint
  pinsave: ["index.html", "pins: pinNotes ? pinNotes.get() : null,\n      note:", "pins: null,\n      note:"],
  // typing a note reaches the tool keys: two guards (the note's own and the page's text-field rule), both taken away
  pinkeys: [["pin_notes.js", "ta.addEventListener(\"keydown\", e => e.stopPropagation());", ""], ["index.html", "t.type !== \"range\" || t.tagName === \"TEXTAREA\" || t.tagName === \"SELECT\")) return;\n    const k = e.key;", "t.type !== \"range\" || t.tagName === \"SELECT\")) return;\n    const k = e.key;"]],
  // the hand-off has no picture
  pinpicture: ["pin_notes.js", "if (!o.snapshot) return null;", "return null;"],
  // a pin drawn on the view catches the mouse, so a drag that starts on a pin no longer turns the view
  pinblock: ["pin_notes.js", "pointer-events: none; user-select: none; }", "pointer-events: auto; user-select: none; }"],
  // a finger drops its pin as it touches, so a two-finger pinch drops a stray pin
  pintouch: ["index.html", '{ drag = e.pointerType === "touch" ? { kind: "pintap", x: e.clientX, y: e.clientY } : pinNotes.tryDrop', '{ drag = e.pointerType === "touch" ? pinNotes.tryDrop(e.clientX, e.clientY) && { kind: "none" } : pinNotes.tryDrop'],
  // the points are left in the page's own space, not the model file's
  pinunits: ["index.html", "return src ? ModelIO.joinPoints([pt.x, pt.y, pt.z], src.scale, src.offset) : [pt.x, pt.y, pt.z];", "return [pt.x, pt.y, pt.z];"],
};
let fails = 0; function check(name, ok, info) { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : "")); }
// a plain test model in centimetres (so the page scales it): a tall box (body) and a wider short box round its middle
// (tunic), each side cut into a fine grid (the brush paints faces whose middles it covers)
function boxObj() {
  const L = [], N = 24; let base = 0;
  const box = (nm, lo, hi) => {
    L.push("o " + nm);
    for (let ax = 0; ax < 3; ax++) for (const side of [0, 1]) {
      const u = (ax + 1) % 3, v = (ax + 2) % 3, start = base;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const p = [0, 0, 0]; p[ax] = side ? hi[ax] : lo[ax]; p[u] = lo[u] + (hi[u] - lo[u]) * i / N; p[v] = lo[v] + (hi[v] - lo[v]) * j / N; L.push("v " + p.join(" ")); }
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = start + i * (N + 1) + j + 1, b2 = a + N + 1; L.push(side ? "f " + a + " " + b2 + " " + (b2 + 1) + " " + (a + 1) : "f " + a + " " + (a + 1) + " " + (b2 + 1) + " " + b2); }
      base += (N + 1) * (N + 1);
    }
  };
  box("body", [-15, 0, -10], [15, 175, 10]); box("tunic", [-20, 80, -14], [20, 145, 14]);
  return L.join("\n") + "\n";
}
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meshshears-pins-"));
  fs.cpSync(DIR, tmp, { recursive: true, filter: f => !/[\\/](\.git|finder[\\/]model)([\\/]|$)/.test(f) });
  if (B) { const br = BREAKS[B]; if (!br) throw new Error("unknown BREAK " + B);
    for (const [file, from, to] of Array.isArray(br[0]) ? br : [br]) { const f = path.join(tmp, file), s = fs.readFileSync(f, "utf8"); if (!s.includes(from)) throw new Error("BREAK " + B + " not found in " + file); fs.writeFileSync(f, s.replace(from, to)); } }
  const model = path.join(tmp, "boxes.obj"); fs.writeFileSync(model, boxObj());
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--allow-file-access-from-files"] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true, hasTouch: true }), pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.goto("file://" + path.join(tmp, "index.html"));
  await pg.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await pg.setInputFiles("#modelInput", model);
  await pg.waitForFunction(() => window.__meshshears && window.__meshshears.S.fig && window.__meshshears.S.nFaces > 0, null, { timeout: 60000 }); await pg.waitForTimeout(600);
  await pg.evaluate(() => { for (const id of ["guide"]) { const g = document.getElementById(id); if (g) g.hidden = true; } window.__meshshears.setTool("brush"); });
  const box = await pg.locator("#view").boundingBox();
  const st = () => pg.evaluate(() => { const M = window.__meshshears, S = M.S; const painted = S.undo.length;
    return { tool: S.tool, painted, az: S.orbit.az, dist: S.orbit.dist, pins: M.pinNotes().get().pins.length }; });
  // a spot on the tunic
  const spots = await pg.evaluate(() => { const M = window.__meshshears, r = document.getElementById("view").getBoundingClientRect(), out = [];
    for (let y = 0.1; y < 0.9; y += 0.01) for (let x = 0.2; x < 0.8; x += 0.01) { const cx = r.left + x * r.width, cy = r.top + y * r.height; if (M.faceAtClient(cx, cy) >= 0) out.push({ x: cx, y: cy }); }
    return out; });
  check("setup: the model is on the view", spots.length > 50, spots.length + " spots over it");
  const spot = spots[Math.floor(spots.length / 2)], spotB = spots[Math.floor(spots.length / 3)], spotC = spots[Math.floor(spots.length * 2 / 3)];
  const s0 = await st();
  // 1. off: the brush paints as before and no pin drops
  await pg.mouse.move(spot.x, spot.y); await pg.mouse.down(); await pg.mouse.move(spot.x + 6, spot.y + 4, { steps: 3 }); await pg.mouse.up(); await pg.waitForTimeout(200);
  const s1 = await st();
  check("off: with Pin a note off, a stroke with the Brush paints as before (one more undo step) and drops no pin", s1.painted > s0.painted && s1.pins === 0, JSON.stringify([s0, s1]));
  // 2. on: a click drops pin 1 and paints nothing
  await pg.click("#pinNoteToggle");
  await pg.mouse.click(spotB.x, spotB.y); await pg.waitForTimeout(200);
  const s2 = await st();
  check("pindrop: with Pin a note on, a click drops numbered pin 1 and paints nothing (no undo step)", s2.pins === 1 && s2.painted === s1.painted, JSON.stringify(s2));
  check("pindrop: pin 1 is drawn on the view", (await pg.locator(".pn-pin").count()) === 1);
  const pin1 = await pg.evaluate(() => window.__meshshears.pinNotes().get().pins[0] || null);
  const mp = pin1 && pin1.model;
  check("pinunits: the pin's point is in the model file's own units (on the centimetre test model, inside the tunic box)", !!mp && Math.abs(mp[0]) <= 20.01 && mp[1] >= 79.99 && mp[1] <= 145.01 && Math.abs(mp[2]) <= 14.01 && (Math.abs(Math.abs(mp[0]) - 20) < 0.5 || Math.abs(Math.abs(mp[2]) - 14) < 0.5), JSON.stringify(mp) + " " + (pin1 && JSON.stringify(pin1.info)));
  // 3. typing a note
  const t0 = (await st()).tool;
  if (s2.pins) { await pg.locator(".pn-row textarea").first().click(); await pg.keyboard.type("Fill leaked onto the belt"); }
  const note = await pg.evaluate(() => { const p = window.__meshshears.pinNotes().get().pins[0]; return p ? p.text : null; }), s3 = await st();
  check("pinkeys: typing a note keeps it and changes no tool (F, L, E... stay in the note)", note === "Fill leaked onto the belt" && s3.tool === t0, JSON.stringify({ note, tool: s3.tool, was: t0 }));
  // 4. controls while on: right drag (started on pin 1) turns, wheel zooms, keys pick tools
  await pg.mouse.move(spotB.x, spotB.y); await pg.mouse.down({ button: "right" }); await pg.mouse.move(spot.x + 140, spot.y + 30, { steps: 6 }); await pg.mouse.up({ button: "right" });
  await pg.waitForTimeout(150); const s4 = await st();
  check("pinsteal/pinblock: with Pin a note on, right drag (started on pin 1 itself) still turns the view and drops no pin", Math.abs(s4.az - s3.az) > 0.05 && s4.pins === s3.pins, "az " + s3.az.toFixed(3) + " -> " + s4.az.toFixed(3) + ", pins " + s4.pins);
  await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await pg.mouse.wheel(0, -300); await pg.waitForTimeout(150); const s5 = await st();
  check("controls: the wheel still zooms with Pin a note on", Math.abs(s5.dist - s4.dist) > 1e-3, s4.dist.toFixed(3) + " -> " + s5.dist.toFixed(3));
  await pg.locator("#view").focus(); await pg.keyboard.press("f"); await pg.waitForTimeout(100); const s6 = await st();
  check("controls: tool keys still work with Pin a note on (F picks Fill)", s6.tool === "fill", s6.tool);
  await pg.evaluate(() => { window.__meshshears.setTool("brush"); window.__meshshears.S.orbit.az = 0; });
  await pg.mouse.click(spotC.x, spotC.y); await pg.waitForTimeout(150);
  const nums = await pg.evaluate(() => window.__meshshears.pinNotes().get().pins.map(p => p.n));
  check("pindrop: the next pin is number 2", JSON.stringify(nums) === "[1,2]", JSON.stringify(nums));
  // 5. touch
  await pg.touchscreen.tap(spot.x, spot.y); await pg.waitForTimeout(200);
  const nt = await pg.evaluate(() => window.__meshshears.pinNotes().get().pins.map(p => p.n));
  check("pintouch: a one-finger tap drops pin 3", JSON.stringify(nt) === "[1,2,3]", JSON.stringify(nt));
  const cdp = await ctx.newCDPSession(pg), cx = box.x + box.width / 2, cy = box.y + box.height / 2, d0 = (await st()).dist;
  const tp = a => [{ x: cx - a, y: cy, id: 1 }, { x: cx + a, y: cy, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: tp(40) });
  for (let a = 50; a <= 160; a += 10) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: tp(a) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await pg.waitForTimeout(200);
  const pz = await st();
  check("pintouch: with Pin a note on, a two-finger pinch still zooms and drops no pin", Math.abs(pz.dist - d0) > 1e-3 && pz.pins === 3, "dist " + d0.toFixed(3) + " -> " + pz.dist.toFixed(3) + ", pins " + pz.pins);
  await pg.evaluate(() => { const P = window.__meshshears.pinNotes(), g = P.get(); g.pins = g.pins.filter(p => p.n < 3); g.next = 3; P.set(g); });
  await pg.click("#pinNoteToggle");
  // 6. kept with the paint and brought back
  const back = await pg.evaluate(() => { const M = window.__meshshears, d = JSON.parse(JSON.stringify(M.paintData())); M.pinNotes().set(null); M.applyPaintData(d, true); return M.pinNotes().get().pins.map(p => [p.n, p.text]); });
  check("pinsave: pins and their notes are kept with the paint and come back", back.length === 2 && back[0][1] === "Fill leaked onto the belt", JSON.stringify(back));
  // 7. hand-off
  const [dl] = await Promise.all([pg.waitForEvent("download", { timeout: 20000 }).catch(() => null), pg.click("#pinNoteHand")]);
  let names = [], md = "", png = 0;
  if (dl) { const u8 = fs.readFileSync(await dl.path()); let o = 0;
    while (o + 30 < u8.length && u8.readUInt32LE(o) === 0x04034b50) { const n = u8.readUInt16LE(o + 26), sz = u8.readUInt32LE(o + 18), nm = u8.slice(o + 30, o + 30 + n).toString(), data = u8.slice(o + 30 + n, o + 30 + n + sz);
      names.push(nm); if (nm === "notes_for_agent.md") md = data.toString(); if (nm === "view.png") png = data.length; o += 30 + n + sz; } }
  check("handoff: Hand off to agent saves a zip with the notes, the points and a picture", names.join(",") === "notes_for_agent.md,notes.json,view.png", names.join(","));
  check("handoff: the notes name each pin, its note, its piece, its face and where it is in the model's units", /## 1/.test(md) && md.includes("Fill leaked onto the belt") && /model_point: -?\d/.test(md) && /face: \d/.test(md), md.slice(0, 200).replace(/\n/g, " | "));
  check("pinpicture: the picture is a real image of the view", png > 2000, png + " bytes");
  await pg.click(".pn-row button >> nth=0"); await pg.waitForTimeout(100);
  const left = await pg.evaluate(() => window.__meshshears.pinNotes().get().pins.map(p => p.n));
  check("remove: Remove 1 takes away pin 1 only", JSON.stringify(left) === "[2]", JSON.stringify(left));
  const bad = errs.filter(e => !/figures\.json|ServiceWorker/.test(e));
  check("noerrors: no page errors", bad.length === 0, bad.slice(0, 3).join(" | "));
  await browser.close();
  console.log(fails ? fails + " pin checks FAILED" : "all pin checks pass");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
