const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const files = ["laws.js", "sim.js", "audio.js"];

for (const file of files) {
  assert.ok(fs.existsSync(path.join(root, file)), `${file} should exist`);
}

let audioContextsCreated = 0;

class FakeAudioParam {
  constructor(value) {
    this.value = value;
  }

  cancelScheduledValues() {}
  setTargetAtTime(value) {
    this.value = value;
  }
  setValueAtTime(value) {
    this.value = value;
  }
  exponentialRampToValueAtTime(value) {
    this.value = value;
  }
}

class FakeAudioNode {
  connect() {
    return this;
  }
}

class FakeGain extends FakeAudioNode {
  constructor() {
    super();
    this.gain = new FakeAudioParam(0);
  }
}

class FakeOscillator extends FakeAudioNode {
  constructor() {
    super();
    this.type = "sine";
    this.frequency = new FakeAudioParam(440);
  }

  start() {}
  stop() {}
}

class FakeFilter extends FakeAudioNode {
  constructor() {
    super();
    this.type = "lowpass";
    this.frequency = new FakeAudioParam(900);
  }
}

class FakeAudioContext {
  constructor() {
    audioContextsCreated += 1;
    this.currentTime = 0;
    this.destination = new FakeAudioNode();
    this.state = "running";
  }

  createGain() {
    return new FakeGain();
  }
  createOscillator() {
    return new FakeOscillator();
  }
  createBiquadFilter() {
    return new FakeFilter();
  }
  resume() {
    this.state = "running";
  }
}

const context = {
  console,
  Math,
  Date,
  setTimeout,
  clearTimeout,
  window: {},
};
context.globalThis = context.window;
context.window.window = context.window;
context.window.AudioContext = FakeAudioContext;

vm.createContext(context);

for (const file of files) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  vm.runInContext(source, context, { filename: file });
}

const lawbox = context.window.LAWBOX;

assert.ok(lawbox, "window.LAWBOX should be defined");
assert.ok(lawbox.laws, "LAWBOX.laws should be defined");
assert.ok(lawbox.sim, "LAWBOX.sim should be defined");
assert.ok(lawbox.audio, "LAWBOX.audio should be defined");
assert.strictEqual(lawbox.laws.byId, undefined, "laws should expose only the public contract");

const lawIds = Array.from(lawbox.laws.defs, (law) => law.id);
assert.deepStrictEqual(
  lawIds,
  ["gravity", "hunger", "echo", "orbit", "mischief", "bloom", "memory", "time"],
  "laws should match the locked v2 order",
);
assert.deepStrictEqual(
  Array.from(lawbox.laws.defs, (law) => law.unlockAt || 0),
  [0, 0, 0, 0, 0, 4, 9, 15],
  "new laws should expose unlock thresholds",
);

const expectedMarquee = [
  { lawSet: ["gravity", "hunger"], name: "Snack Moons" },
  { lawSet: ["echo", "mischief"], name: "The Copycats" },
  { lawSet: ["orbit", "echo"], name: "Ghost Carousels" },
  { lawSet: ["gravity", "orbit"], name: "Doom Spirals" },
  { lawSet: ["hunger", "mischief"], name: "Feral Sparks" },
  { lawSet: ["gravity", "bloom"], name: "Planet Flowers" },
  { lawSet: ["memory", "echo"], name: "Ancestral Choir" },
  { lawSet: ["time", "mischief"], name: "Clock Riots" },
  { lawSet: ["bloom", "hunger"], name: "Nectar Frenzy" },
  { lawSet: ["time", "orbit"], name: "Hourglass Rings" },
];

for (const combo of expectedMarquee) {
  const phenomenon = lawbox.laws.phenomenonFor(combo.lawSet.slice().reverse());
  assert.strictEqual(phenomenon.name, combo.name);
  assert.strictEqual(phenomenon.isMarquee, true);
  assert.strictEqual(typeof phenomenon.lore, "string");
  assert.ok(phenomenon.lore.length > 12);
  assert.deepStrictEqual(Array.from(phenomenon.tags).sort(), combo.lawSet.slice().sort());
}

const proceduralPhenomenon = lawbox.laws.phenomenonFor(["echo", "mischief", "orbit"]);
const proceduralOne = lawbox.laws.nameStack(["echo", "mischief", "orbit"]);
const proceduralTwo = lawbox.laws.nameStack(["orbit", "echo", "mischief"]);
const proceduralOther = lawbox.laws.nameStack(["gravity", "echo", "hunger"]);
assert.strictEqual(proceduralPhenomenon.isMarquee, false);
assert.deepStrictEqual(Array.from(proceduralPhenomenon.tags), ["echo", "orbit", "mischief"]);
assert.strictEqual(
  proceduralOne,
  proceduralTwo,
  "procedural names should be deterministic regardless of input order",
);
assert.notStrictEqual(proceduralOne, "Ghost Carousels");
assert.notStrictEqual(proceduralOne, proceduralOther, "different stacks should vary their generated names");

lawbox.sim.init({ width: 640, height: 420, count: 240 });
lawbox.sim.setControls({
  active: [
    { id: "gravity", intensity: 1 },
    { id: "hunger", intensity: 0.8 },
    { id: "echo", intensity: 0.6 },
    { id: "mischief", intensity: 0.5 },
  ],
  pointer: { x: 320, y: 210, down: true },
  addCrumb: true,
});
lawbox.sim.step(1 / 60);

const snapshot = lawbox.sim.snapshot();
assert.strictEqual(snapshot.motes.length, 240);
assert.deepStrictEqual(
  Array.from(snapshot.active, (law) => law.id),
  ["hunger", "echo", "mischief"],
  "sim should keep the newest three active laws",
);
assert.ok(snapshot.crumbs.length > 0, "pointer crumbs should be added");
assert.ok(snapshot.phenomenon, "active laws should produce a phenomenon");
assert.ok(
  snapshot.events.some((event) => event.type === "phenomenon"),
  "new phenomenon should emit a transient event",
);
assert.ok(
  snapshot.motes.every((mote) => typeof mote.x === "number" && typeof mote.vx === "number"),
  "motes should expose numeric state",
);
assert.deepStrictEqual(Object.keys(snapshot.crumbs[0]).sort(), ["life", "x", "y"]);
assert.deepStrictEqual(Object.keys(snapshot.active[0]).sort(), ["id", "intensity"]);
assert.deepStrictEqual(Object.keys(snapshot.phenomenon).sort(), ["id", "isMarquee", "lore", "name"]);

lawbox.sim.init({ width: 320, height: 240, count: 12 });
lawbox.sim.setControls({ active: ["gravity", "hunger", "echo"] });
lawbox.sim.step(1 / 60);
lawbox.sim.setControls({ active: ["gravity", "hunger", "echo", "orbit"] });
lawbox.sim.step(1 / 60);
assert.deepStrictEqual(
  Array.from(lawbox.sim.snapshot().active, (law) => law.id),
  ["hunger", "echo", "orbit"],
  "a fourth active law should replace the oldest remembered law",
);

lawbox.sim.init({ width: 320, height: 240, count: 12 });
lawbox.sim.setControls({ active: ["echo"] });
lawbox.sim.step(1 / 60);
assert.ok(
  lawbox.sim.snapshot().motes.some((mote) => mote.ghost),
  "echo should expose delayed ghost positions",
);

lawbox.sim.init({ width: 320, height: 240, count: 24 });
lawbox.sim.setControls({ active: ["bloom"] });
for (let i = 0; i < 24; i += 1) {
  lawbox.sim.step(1 / 60);
}
assert.ok(
  lawbox.sim.snapshot().motes.some((mote) => mote.mood === "bloom" || mote.size > 5),
  "bloom should create visibly blossoming motes",
);

lawbox.sim.init({ width: 320, height: 240, count: 24 });
lawbox.sim.setControls({ active: ["memory"] });
for (let i = 0; i < 4; i += 1) {
  lawbox.sim.step(1 / 60);
}
assert.ok(
  lawbox.sim.snapshot().motes.some((mote) => mote.mood === "memory" || mote.ghost),
  "memory should expose fossil/ghost-like traces",
);

lawbox.sim.init({ width: 320, height: 240, count: 24 });
lawbox.sim.setControls({ active: [{ id: "time", intensity: 1 }] });
const fastInitialAge = lawbox.sim.snapshot().motes[0].age;
lawbox.sim.step(1 / 60);
const fastAgeDelta = lawbox.sim.snapshot().motes[0].age - fastInitialAge;
lawbox.sim.init({ width: 320, height: 240, count: 24 });
lawbox.sim.setControls({ active: [{ id: "time", intensity: 0.2 }] });
const slowInitialAge = lawbox.sim.snapshot().motes[0].age;
lawbox.sim.step(1 / 60);
const slowAgeDelta = lawbox.sim.snapshot().motes[0].age - slowInitialAge;
assert.ok(fastAgeDelta > slowAgeDelta * 1.5, "time intensity should warp effective sim speed");

assert.doesNotThrow(() => lawbox.audio.setActive(snapshot.active));
assert.strictEqual(audioContextsCreated, 0, "setActive should not create audio before explicit init");
assert.strictEqual(lawbox.audio.init(), true, "audio init should succeed with AudioContext");
assert.strictEqual(audioContextsCreated, 1, "explicit init should create exactly one AudioContext");
assert.doesNotThrow(() => lawbox.audio.setActive(snapshot.active));
assert.doesNotThrow(() => lawbox.audio.event({ type: "phenomenon", name: "Test" }));

console.log("lawbox contract tests passed");
