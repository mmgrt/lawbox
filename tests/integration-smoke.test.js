/* Headless integration smoke test (owner: claude).
   We can't open a browser in this environment, so we stub just enough DOM /
   canvas / WebAudio to load ALL FIVE scripts in contract order and drive the
   real flow: open the curtain, toggle Gravity + Hunger, run frames, and prove
   the whole pipeline (laws -> sim -> render -> main -> audio) runs without
   throwing and fires the "Snack Moons" discovery all the way to localStorage. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");

// ---- shared mutable harness state --------------------------------------
let clock = 0;
let rafQ = [];
let timerQ = [];
const noop = function () {};

function makeCtx() {
  return {
    globalCompositeOperation: "", fillStyle: "", strokeStyle: "",
    globalAlpha: 1, lineWidth: 1, lineCap: "", shadowBlur: 0, font: "",
    setTransform: noop, fillRect: noop, clearRect: noop, beginPath: noop,
    arc: noop, fill: noop, stroke: noop, moveTo: noop, lineTo: noop,
    closePath: noop, save: noop, restore: noop, drawImage: noop,
    translate: noop, scale: noop, rect: noop, fillText: noop,
    createRadialGradient: function () { return { addColorStop: noop }; },
    createLinearGradient: function () { return { addColorStop: noop }; }
  };
}

function makeEl(tag) {
  const el = {
    tagName: tag, children: [], parentNode: null, _handlers: {}, _class: {},
    dataset: {}, _attrs: {}, _html: "", title: "", type: "", textContent: "",
    offsetWidth: 100, offsetHeight: 100, id: "",
    style: { _m: {}, setProperty: function (k, v) { this._m[k] = v; }, removeProperty: function (k) { delete this._m[k]; } },
    classList: {
      add: function () { for (let i = 0; i < arguments.length; i++) el._class[arguments[i]] = 1; },
      remove: function () { for (let i = 0; i < arguments.length; i++) delete el._class[arguments[i]]; },
      toggle: function (c, on) { if (on === undefined) on = !el._class[c]; if (on) el._class[c] = 1; else delete el._class[c]; return !!on; },
      contains: function (c) { return !!el._class[c]; }
    },
    addEventListener: function (t, fn) { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    removeEventListener: noop,
    appendChild: function (c) { el.children.push(c); c.parentNode = el; return c; },
    setAttribute: function (k, v) { el._attrs[k] = v; if (k === "data-id") el.dataset.id = v; },
    getAttribute: function (k) { return el._attrs[k]; },
    closest: function () { return null; },
    querySelector: function (sel) { return query(el, sel)[0] || null; },
    querySelectorAll: function (sel) { return query(el, sel); },
    getContext: tag === "canvas" ? function () { return makeCtx(); } : undefined,
    emit: function (t, evt) { (el._handlers[t] || []).forEach(function (fn) { fn(evt || { target: el, preventDefault: noop }); }); }
  };
  Object.defineProperty(el, "className", {
    set: function (v) { el._class = {}; String(v).split(/\s+/).forEach(function (c) { if (c) el._class[c] = 1; }); },
    get: function () { return Object.keys(el._class).join(" "); }
  });
  Object.defineProperty(el, "innerHTML", {
    set: function (v) { el._html = v; el.children = []; }, get: function () { return el._html; }
  });
  return el;
}

function matches(el, sel) {
  sel = sel.trim();
  const cm = sel.match(/\.([a-zA-Z0-9_-]+)/);
  const dm = sel.match(/\[data-id="([^"]+)"\]/);
  if (cm && !el._class[cm[1]]) return false;
  if (dm && (!el.dataset || el.dataset.id !== dm[1])) return false;
  return true;
}
function query(rootEl, sel) {
  const out = [];
  (function walk(n) {
    (n.children || []).forEach(function (c) { if (matches(c, sel)) out.push(c); walk(c); });
  })(rootEl);
  return out;
}

// ---- document / window stubs -------------------------------------------
const idReg = {};
idReg.cosmos = makeEl("canvas");
function getEl(id) { if (!idReg[id]) { idReg[id] = makeEl("div"); idReg[id].id = id; } return idReg[id]; }

const slots = [makeEl("button"), makeEl("button"), makeEl("button")];
slots.forEach(function (s) { s._class["pin-slot"] = 1; });

const documentStub = {
  readyState: "loading",
  _handlers: {},
  addEventListener: function (t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
  getElementById: getEl,
  createElement: makeEl,
  querySelectorAll: function (sel) { return sel.indexOf("pin-slot") >= 0 ? slots.slice() : []; },
  documentElement: makeEl("html"),
  body: makeEl("body"),
  emit: function (t, evt) { (this._handlers[t] || []).forEach(function (fn) { fn(evt || {}); }); }
};

const localStore = {};
const localStorageStub = {
  getItem: function (k) { return k in localStore ? localStore[k] : null; },
  setItem: function (k, v) { localStore[k] = String(v); },
  removeItem: function (k) { delete localStore[k]; }
};

const performanceStub = { now: function () { return clock; } };

const windowStub = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  _handlers: {},
  addEventListener: function (t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
  emit: function (t, evt) { (this._handlers[t] || []).forEach(function (fn) { fn(evt || {}); }); },
  requestAnimationFrame: function (fn) { rafQ.push(fn); return rafQ.length; },
  cancelAnimationFrame: noop,
  performance: performanceStub,
  setTimeout: function (fn) { timerQ.push(fn); return timerQ.length; },
  clearTimeout: noop,
  localStorage: localStorageStub,
  AudioContext: undefined, webkitAudioContext: undefined,
  devicePixelRatioValue: 1
};
windowStub.window = windowStub;
windowStub.document = documentStub;

const context = {
  window: windowStub, document: documentStub,
  localStorage: localStorageStub, performance: performanceStub,
  requestAnimationFrame: windowStub.requestAnimationFrame,
  cancelAnimationFrame: noop,
  setTimeout: windowStub.setTimeout, clearTimeout: noop,
  console: console, Math: Math, Date: Date, JSON: JSON,
  parseInt: parseInt, parseFloat: parseFloat, isFinite: isFinite, isNaN: isNaN,
  Array: Array, Object: Object, Number: Number, String: String,
  Boolean: Boolean, Infinity: Infinity
};
vm.createContext(context);

// ---- load all five scripts in contract order ---------------------------
["laws.js", "sim.js", "render.js", "audio.js", "main.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), context, { filename: f });
});

// Spy on render.draw to confirm it gets real snapshots.
let drawCalls = 0;
let lastSnap = null;
const realDraw = context.window.LAWBOX.render.draw;
context.window.LAWBOX.render.draw = function (snap) { drawCalls++; lastSnap = snap; return realDraw.call(this, snap); };

function flushTimers() {
  let guard = 0;
  while (timerQ.length && guard++ < 50) { const q = timerQ; timerQ = []; q.forEach(function (fn) { try { fn(); } catch (e) { throw e; } }); }
}
function tick(n) {
  for (let i = 0; i < n; i++) {
    clock += 16;
    const cbs = rafQ; rafQ = [];
    cbs.forEach(function (fn) { fn(clock); });
    flushTimers();
  }
}

// ---- drive the real user flow ------------------------------------------
documentStub.emit("DOMContentLoaded");   // boot()
flushTimers();

getEl("open-box").emit("click");         // open the box -> starts the loop
const lawButtons = getEl("laws").children;
const defs = context.window.LAWBOX.laws.defs || [];
assert.strictEqual(lawButtons.length, defs.length, "law rail should build one button per law (" + defs.length + ")");

// Any law with unlockAt>0 must start locked (fresh storage = 0 discoveries).
const lockedDef = defs.filter(function (d) { return (d.unlockAt || 0) > 0; })[0];
if (lockedDef) {
  const lb = lawButtons.filter(function (b) { return b.dataset.id === lockedDef.id; })[0];
  assert.ok(lb && lb.classList.contains("locked"), "law '" + lockedDef.id + "' (unlockAt " + lockedDef.unlockAt + ") should start locked");
  const before = lastSnap ? (lastSnap.active || []).length : 0;
  lb.emit("click");                       // clicking a locked law must do nothing
  tick(2);
  assert.ok((lastSnap.active || []).length === before, "clicking a locked law must not activate it");
}

const gravBtn = lawButtons.filter(function (b) { return b.dataset.id === "gravity"; })[0];
const hungBtn = lawButtons.filter(function (b) { return b.dataset.id === "hunger"; })[0];
gravBtn.emit("click");                    // gravity
hungBtn.emit("click");                    // hunger -> Snack Moons (marquee)

tick(50);                                // ~0.8s of frames; dwell(0.35s) should fire discovery

// ---- assertions ---------------------------------------------------------
assert.ok(drawCalls > 10, "render.draw should run every frame (got " + drawCalls + ")");
assert.ok(lastSnap && Array.isArray(lastSnap.motes) && lastSnap.motes.length > 0, "snapshot should carry motes");
assert.ok(typeof lastSnap.liveliness === "number", "snapshot should carry liveliness");

const saved = JSON.parse(localStorageStub.getItem("lawbox.v1") || "{}");
const names = Object.keys(saved.discovered || {}).map(function (k) {
  var d = saved.discovered[k]; return d && d.n ? d.n : d;   // v2 stores {n,k,m}
});
assert.ok(names.indexOf("Snack Moons") >= 0, "Gravity+Hunger should discover & persist 'Snack Moons' (got " + JSON.stringify(names) + ")");

// Nameplate should have been written (after the swap timer flushed).
assert.ok(getEl("phenomenon-name").textContent.length > 0, "nameplate should show a phenomenon name");

// Toggling a 4th law must replace the oldest (max 3 active).
lawButtons[2].emit("click");  // echo  (g,h,e)
lawButtons[3].emit("click");  // orbit (h,e,o) -> gravity dropped
tick(5);
assert.ok(lastSnap.active.length <= 3, "never more than 3 active laws (got " + lastSnap.active.length + ")");

// Open the Almanac — exercises refreshAlmanac end-to-end without throwing.
getEl("almanac-btn").emit("click");
tick(2);
assert.ok(getEl("almanac").classList.contains("open"), "almanac should open");
assert.ok((getEl("almanac-grid").innerHTML || "").indexOf("almanac-card") >= 0, "almanac grid should render wonder cards");
assert.ok((getEl("almanac-counts").innerHTML || "").indexOf("named wonders") >= 0, "almanac should render its counts");

console.log("lawbox integration smoke test passed (" + drawCalls + " frames drawn, discovered: " + JSON.stringify(names) + ")");
