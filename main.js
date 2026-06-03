/* ===========================================================================
   LAWBOX — main.js  (owner: claude)   ·   v2: "a spine without a leash"
   The conductor. Owns the rAF loop and all UI: law rail (with locked/unlockable
   laws), intensity, pin shelf, the Awakening track, the Almanac of wonders,
   light Cosmic Requests, discovery + tiering, and localStorage memory.

   Talks to peer modules ONLY through the locked contract:
     LAWBOX.laws   = { defs[{id,name,glyph,color,blurb,unlockAt?}], marquee[{lawSet,name,lore?}],
                       phenomenonFor(ids), nameStack(ids) }
     LAWBOX.sim    = { init, resize, setControls, step, snapshot }
     LAWBOX.render = { init, resize, draw }
     LAWBOX.audio  = { init, setActive, event }

   FALLBACKS at the bottom stand in if a peer module is absent, so the toy can
   never hard-break. Codex's real laws.js/sim.js/audio.js load first and win.
   ========================================================================= */
(function () {
  "use strict";

  var LB = (window.LAWBOX = window.LAWBOX || {});
  var STORE_KEY = "lawbox.v1";
  var MAX_ACTIVE = 3;
  var ALIVE_AT = 16;            // distinct discoveries to a fully-awake cosmos

  // ---- session state ------------------------------------------------------
  var activeOrder = [];
  var intensity = {};
  var pointer = { x: 0, y: 0, down: false };
  var queuedCrumb = false;
  var lastNameKey = "empty";
  var dwellId = null, dwellT = 0;
  var liveProgress = 0, liveTarget = 0;
  var mainEvents = [];
  var started = false, lastT = 0;
  var awakeningHint = "";
  var almanacOpen = false;
  var request = null;          // current Cosmic Request
  var requestCooldown = 6;     // seconds before the first request appears

  var memory = loadMemory();
  var laws, sim, render, audio;
  var dom = {};

  document.addEventListener("DOMContentLoaded", boot);
  if (document.readyState !== "loading") setTimeout(boot, 0);
  var booted = false;

  function boot() {
    if (booted) return; booted = true;

    installFallbacks();
    laws = LB.laws; sim = LB.sim; render = LB.render; audio = LB.audio;

    dom.canvas = byId("cosmos");
    dom.nameName = byId("phenomenon-name");
    dom.nameSub = byId("phenomenon-sub");
    dom.liveFill = byId("liveliness-fill");
    dom.liveLabel = byId("liveliness-label");
    dom.lawsNav = byId("laws");
    dom.disc = byId("discovery");
    dom.discKicker = dom.disc ? dom.disc.querySelector(".disc-kicker") : null;
    dom.discName = byId("discovery-name");
    dom.discPraise = byId("discovery-praise");
    dom.pinNow = byId("pin-now");
    dom.slots = Array.prototype.slice.call(document.querySelectorAll(".pin-slot"));
    dom.curtain = byId("curtain");
    dom.curtainSub = byId("curtain-sub");
    dom.openBox = byId("open-box");
    dom.toast = byId("toast");
    dom.request = byId("request");
    dom.requestText = byId("request-text");
    dom.almanac = byId("almanac");
    dom.almanacBtn = byId("almanac-btn");
    dom.almanacGrid = byId("almanac-grid");
    dom.almanacCounts = byId("almanac-counts");
    dom.almanacHint = byId("almanac-hint");
    dom.almanacClose = byId("almanac-close");

    render.init(dom.canvas);
    sim.init({ width: window.innerWidth, height: window.innerHeight, count: 240 });

    // Mark already-unlocked laws as "seen" so we don't toast them on load.
    (laws.defs || []).forEach(function (d) { if (isUnlocked(d)) memory.unlockSeen[d.id] = true; });

    buildLawRail();
    buildShelf();
    wirePointer();
    wireResize();
    wireAlmanac();
    refreshProgress();

    var count = discoveredCount();
    if (memory.visits > 0 && count > 0) {
      dom.curtainSub.textContent = "welcome back · " + count + " wonder" + (count === 1 ? "" : "s") +
        " remembered · " + unlockedCount() + "/" + (laws.defs || []).length + " laws woken";
      liveTarget = liveProgress = Math.min(1, count / ALIVE_AT);
      applyLiveCss(liveProgress);
    }
    memory.visits++;

    dom.openBox.addEventListener("click", openTheBox);
    dom.curtain.addEventListener("pointerdown", function (e) {
      if (e.target !== dom.openBox) openTheBox();
    });

    maybeAttractMode();
  }

  function maybeAttractMode() {
    var q = "";
    try {
      var loc = window.location;
      q = (loc && loc.hash ? loc.hash : "") + (loc && loc.search ? loc.search : "");
    } catch (e) { return; }
    if (!/demo|autoplay|shot/i.test(q)) return;
    setTimeout(function () {
      openTheBox();
      dom.curtain.classList.add("hidden");
      toggleLaw("gravity");
      toggleLaw("hunger");
      setTimeout(function () { toggleLaw("echo"); }, 500);
      if (/almanac/i.test(q)) setTimeout(toggleAlmanac, 900);
    }, 120);
  }

  function openTheBox() {
    if (started) return;
    started = true;
    dom.curtain.classList.add("gone");
    try { audio.init(); } catch (e) {}
    lastT = now();
    requestAnimationFrame(loop);
  }

  // ---- law rail -----------------------------------------------------------
  function buildLawRail() {
    dom.lawsNav.innerHTML = "";
    (laws.defs || []).forEach(function (def) {
      var h = hueOf(def.color, def.hue);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "law";
      btn.dataset.id = def.id;
      btn.style.setProperty("--law-h", h);
      btn.style.setProperty("--intensity", "0.6");
      btn.innerHTML =
        '<span class="ring"></span>' +
        '<span class="glyph">' + (def.glyph || "●") + "</span>" +
        '<span class="label">' + esc(def.name) + "</span>" +
        '<span class="lock"><span class="lock-ico">⊘</span><span class="lock-n"></span></span>';
      btn.addEventListener("click", function () { toggleLaw(def.id); });
      btn.addEventListener("wheel", function (e) {
        e.preventDefault();
        if (!isUnlocked(def)) return;
        bumpIntensity(def.id, e.deltaY < 0 ? 0.08 : -0.08);
      }, { passive: false });
      intensity[def.id] = 0.6;
      dom.lawsNav.appendChild(btn);
    });
    updateLawLocks();
  }

  function lawBtn(id) { return dom.lawsNav.querySelector('.law[data-id="' + id + '"]'); }
  function defById(id) { return (laws.defs || []).filter(function (d) { return d.id === id; })[0] || null; }

  function updateLawLocks() {
    (laws.defs || []).forEach(function (def) {
      var b = lawBtn(def.id); if (!b) return;
      var locked = !isUnlocked(def);
      b.classList.toggle("locked", locked);
      var need = Math.max(0, (def.unlockAt || 0) - discoveredCount());
      var n = b.querySelector(".lock-n"); if (n) n.textContent = locked ? String(need) : "";
      b.title = locked
        ? def.name + " — locked · discover " + need + " more wonder" + (need === 1 ? "" : "s") + " to wake it"
        : def.name + " — " + (def.blurb || "");
    });
  }

  function toggleLaw(id) {
    var def = defById(id);
    if (def && !isUnlocked(def)) { nudgeLocked(id); return; }
    var i = activeOrder.indexOf(id);
    if (i >= 0) {
      activeOrder.splice(i, 1);
      var rb = lawBtn(id); if (rb) rb.classList.remove("active");
    } else {
      if (activeOrder.length >= MAX_ACTIVE) {
        var dropped = activeOrder.shift();
        var db = lawBtn(dropped);
        if (db) { db.classList.remove("active"); db.classList.add("dropping"); setTimeout(function () { db.classList.remove("dropping"); }, 460); }
      }
      activeOrder.push(id);
      var ab = lawBtn(id); if (ab) ab.classList.add("active");
    }
    dom.pinNow.disabled = activeOrder.length === 0;
    pushControls();
  }

  function nudgeLocked(id) {
    var b = lawBtn(id); if (!b) return;
    b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake");
    var def = defById(id);
    if (def) toast(def.glyph + " " + def.name + " sleeps still — " +
      Math.max(0, (def.unlockAt || 0) - discoveredCount()) + " more wonders to wake it", hueOf(def.color, def.hue));
  }

  function bumpIntensity(id, d) {
    intensity[id] = clamp(intensity[id] == null ? 0.6 : intensity[id] + d, 0.2, 1);
    var b = lawBtn(id); if (b) b.style.setProperty("--intensity", intensity[id].toFixed(2));
    if (activeOrder.indexOf(id) >= 0) pushControls();
  }

  function activeArray() {
    return activeOrder.map(function (id) { return { id: id, intensity: intensity[id] == null ? 0.6 : intensity[id] }; });
  }
  function pushControls() {
    sim.setControls({ active: activeArray(), pointer: { x: pointer.x, y: pointer.y, down: pointer.down }, addCrumb: false });
    if (request) maybeFulfilRequest();
  }

  // ---- unlock system ------------------------------------------------------
  function discoveredCount() { return Object.keys(memory.discovered).length; }
  function isUnlocked(def) { return ((def && def.unlockAt) || 0) <= discoveredCount(); }
  function unlockedCount() { return (laws.defs || []).filter(isUnlocked).length; }
  function nextLockedLaw() {
    var best = null;
    (laws.defs || []).forEach(function (def) {
      if (!isUnlocked(def) && (!best || (def.unlockAt || 0) < (best.unlockAt || 0))) best = def;
    });
    return best;
  }
  function checkUnlocks() {
    (laws.defs || []).forEach(function (def) {
      if (isUnlocked(def) && (def.unlockAt || 0) > 0 && !memory.unlockSeen[def.id]) {
        memory.unlockSeen[def.id] = true;
        celebrateUnlock(def);
      }
    });
    updateLawLocks();
  }
  function celebrateUnlock(def) {
    toast("✨ a new law wakes — " + def.name.toUpperCase() + " · " + (def.blurb || ""), hueOf(def.color, def.hue), 2600);
    var b = lawBtn(def.id);
    if (b) { b.classList.remove("just-unlocked"); void b.offsetWidth; b.classList.add("just-unlocked"); }
    mainEvents.push({ type: "discovery", name: def.name, x: window.innerWidth / 2, y: window.innerHeight - 120, age: 0, hue: hueOf(def.color, def.hue) });
    try { audio.event({ type: "discovery", marquee: true }); } catch (e) {}
  }

  function refreshProgress() {
    liveTarget = Math.min(1, discoveredCount() / ALIVE_AT);
    checkUnlocks();
    updateAwakening();
    if (almanacOpen) refreshAlmanac();
  }
  function updateAwakening() {
    var nl = nextLockedLaw();
    awakeningHint = nl
      ? nl.glyph + " " + nl.name.toLowerCase() + " in " + Math.max(0, (nl.unlockAt || 0) - discoveredCount())
      : "every law awake";
  }

  // ---- pin shelf ----------------------------------------------------------
  function buildShelf() {
    dom.slots.forEach(function (slot, idx) {
      paintSlot(slot, memory.pins[idx]);
      slot.addEventListener("click", function () { if (memory.pins[idx]) restorePin(idx); else pinInto(idx); });
    });
    dom.pinNow.addEventListener("click", function () {
      var idx = memory.pins.indexOf(null); if (idx < 0) idx = 0; pinInto(idx);
    });
  }
  function pinInto(idx) {
    if (activeOrder.length === 0) return;
    var ids = activeOrder.slice();
    var ph = laws.phenomenonFor(ids) || { name: laws.nameStack(ids) };
    memory.pins[idx] = {
      laws: ids,
      intensity: ids.reduce(function (o, id) { o[id] = intensity[id]; return o; }, {}),
      name: ph.name,
      h: hueOf((defById(ids[0]) || {}).color, 265)
    };
    paintSlot(dom.slots[idx], memory.pins[idx]);
    saveMemory();
  }
  function restorePin(idx) {
    var pin = memory.pins[idx]; if (!pin) return;
    activeOrder.forEach(function (id) { var b = lawBtn(id); if (b) b.classList.remove("active"); });
    activeOrder = [];
    pin.laws.forEach(function (id) {
      var def = defById(id);
      if (def && !isUnlocked(def)) return;     // never restore a now-locked law
      if (activeOrder.length >= MAX_ACTIVE) return;
      activeOrder.push(id);
      intensity[id] = (pin.intensity && pin.intensity[id]) || 0.6;
      var b = lawBtn(id);
      if (b) { b.classList.add("active"); b.style.setProperty("--intensity", intensity[id].toFixed(2)); }
    });
    dom.pinNow.disabled = activeOrder.length === 0;
    pushControls();
  }
  function paintSlot(slot, pin) {
    if (pin) {
      slot.classList.add("filled");
      slot.style.setProperty("--slot-h", pin.h || 265);
      slot.innerHTML = "<span>" + esc(shorten(pin.name, 22)) + "</span>";
    } else {
      slot.classList.remove("filled");
      slot.innerHTML = '<span class="pin-empty">+</span>';
    }
  }

  // ---- Almanac ------------------------------------------------------------
  function wireAlmanac() {
    if (dom.almanacBtn) dom.almanacBtn.addEventListener("click", toggleAlmanac);
    if (dom.almanacClose) dom.almanacClose.addEventListener("click", toggleAlmanac);
  }
  function toggleAlmanac() {
    almanacOpen = !almanacOpen;
    if (dom.almanac) dom.almanac.classList.toggle("open", almanacOpen);
    if (almanacOpen) refreshAlmanac();
  }
  function marqueeFound(m) {
    var ph = laws.phenomenonFor(m.lawSet);
    return ph && memory.discovered[ph.id];
  }
  function refreshAlmanac() {
    if (!dom.almanacGrid) return;
    var marq = laws.marquee || [];
    var found = 0, html = "";
    marq.forEach(function (m) {
      var f = marqueeFound(m);
      if (f) found++;
      var bothUnlocked = (m.lawSet || []).every(function (id) { var d = defById(id); return d && isUnlocked(d); });
      var glyphs = (m.lawSet || []).map(function (id) { var d = defById(id); return d ? d.glyph : "?"; }).join(" ");
      if (f) {
        html += '<div class="almanac-card found" style="--card-h:' + hueOf((defById(m.lawSet[0]) || {}).color, 265) + '">' +
          '<div class="ac-glyphs">' + esc(glyphs) + '</div>' +
          '<div class="ac-name">' + esc(m.name) + '</div>' +
          '<div class="ac-lore">' + esc(m.lore || "a wonder, catalogued.") + '</div></div>';
      } else {
        html += '<div class="almanac-card">' +
          '<div class="ac-glyphs">' + (bothUnlocked ? esc(glyphs) : "✧ ✧") + '</div>' +
          '<div class="ac-name">???</div>' +
          '<div class="ac-lore">' + (bothUnlocked ? "a wonder waiting in this pairing" : "needs laws you haven't woken") + '</div></div>';
      }
    });
    dom.almanacGrid.innerHTML = html;

    var greater = 0, wild = 0;
    Object.keys(memory.discovered).forEach(function (id) {
      var d = memory.discovered[id]; if (d.m) return;
      if ((d.k || 2) >= 3) greater++; else wild++;
    });
    if (dom.almanacCounts) {
      dom.almanacCounts.innerHTML =
        stat(found + "/" + marq.length, "named wonders") +
        stat(String(greater), "greater wonders") +
        stat(String(wild), "wild wonders") +
        stat(unlockedCount() + "/" + (laws.defs || []).length, "laws woken");
    }
    if (dom.almanacHint) {
      var next = marq.filter(function (m) {
        return !marqueeFound(m) && (m.lawSet || []).every(function (id) { var d = defById(id); return d && isUnlocked(d); });
      })[0];
      dom.almanacHint.textContent = next
        ? "the dark hums for " + (next.lawSet || []).map(function (id) { var d = defById(id); return d ? d.glyph : "?"; }).join(" + ") + " …"
        : (found === marq.length ? "every named wonder found. the cosmos is yours." : "wake more laws to hear what the dark wants.");
    }
  }
  function stat(big, small) { return '<div class="stat"><b>' + esc(big) + "</b><span>" + esc(small) + "</span></div>"; }

  // ---- Cosmic Requests (light) -------------------------------------------
  var REQUESTS = [
    { text: "make something that circles while it eats", tags: ["orbit", "hunger"] },
    { text: "show the dark a thing that copies itself badly", tags: ["echo", "mischief"] },
    { text: "make weight that refuses to stay put", tags: ["gravity", "mischief"] },
    { text: "give the void a haunted little waltz", tags: ["orbit", "echo"] },
    { text: "feed something heavy until it forms moons", tags: ["gravity", "hunger"] },
    { text: "grow a hungry garden", tags: ["bloom", "hunger"] },
    { text: "make weight that remembers where it came from", tags: ["gravity", "memory"] },
    { text: "build a waltz played at the speed of honey", tags: ["time", "orbit"] },
    { text: "let flowers keep a time that doesn't exist", tags: ["bloom", "orbit"] },
    { text: "make a memory that echoes", tags: ["memory", "echo"] }
  ];
  function eligibleRequests() {
    return REQUESTS.filter(function (r) {
      return r.tags.every(function (t) { var d = defById(t); return d && isUnlocked(d); });
    });
  }
  function pickRequest() {
    var pool = eligibleRequests().filter(function (r) { return !request || r.text !== request.text; });
    if (!pool.length) { request = null; if (dom.request) dom.request.classList.remove("show"); return; }
    request = pool[Math.floor(Math.random() * pool.length)];
    if (dom.requestText) dom.requestText.textContent = "the dark wishes: “" + request.text + "”";
    if (dom.request) { dom.request.classList.add("show"); }
  }
  function maybeFulfilRequest() {
    if (!request) return;
    var ok = request.tags.every(function (t) { return activeOrder.indexOf(t) >= 0; });
    if (!ok) return;
    toast("✓ the dark is pleased.", 150, 2200);
    mainEvents.push({ type: "discovery", name: "pleased", x: pointer.x || window.innerWidth / 2, y: pointer.y || window.innerHeight / 2, age: 0, hue: 150 });
    try { audio.event({ type: "discovery", marquee: true }); } catch (e) {}
    memory.requestsDone = (memory.requestsDone || 0) + 1;
    saveMemory();
    request = null;
    if (dom.request) dom.request.classList.remove("show");
    requestCooldown = 18;       // a breather before the dark asks again
  }
  function tickRequests(dt) {
    if (!started) return;
    if (request) return;
    requestCooldown -= dt;
    if (requestCooldown <= 0 && discoveredCount() >= 2 && eligibleRequests().length) pickRequest();
  }

  // ---- pointer & resize ---------------------------------------------------
  function wirePointer() {
    window.addEventListener("pointermove", function (e) { pointer.x = e.clientX; pointer.y = e.clientY; });
    window.addEventListener("pointerdown", function (e) {
      if (e.target.closest && e.target.closest("#laws, #shelf, #curtain, #liveliness, #almanac, #almanac-btn, #request")) return;
      pointer.down = true; pointer.x = e.clientX; pointer.y = e.clientY; queuedCrumb = true;
    });
    window.addEventListener("pointerup", function () { pointer.down = false; });
  }
  function wireResize() {
    var t;
    window.addEventListener("resize", function () {
      clearTimeout(t);
      t = setTimeout(function () {
        render.resize(window.innerWidth, window.innerHeight);
        if (sim.resize) sim.resize(window.innerWidth, window.innerHeight);
      }, 120);
    });
  }

  // ---- the loop -----------------------------------------------------------
  function loop() {
    var t = now();
    var dt = Math.min(0.05, (t - lastT) / 1000) || 0.016;
    lastT = t;

    sim.setControls({ active: activeArray(), pointer: { x: pointer.x, y: pointer.y, down: pointer.down }, addCrumb: queuedCrumb });
    queuedCrumb = false;

    sim.step(dt);
    var snap = sim.snapshot() || {};

    handleDiscovery(snap, dt);
    advanceLiveliness(snap, dt);
    if (request) maybeFulfilRequest();
    tickRequests(dt);

    snap.liveliness = Math.max(snap.liveliness || 0, liveProgress);
    snap.events = (snap.events || []).concat(ageEvents(dt));

    render.draw(snap);
    try { audio.setActive(activeArray()); } catch (e) {}

    requestAnimationFrame(loop);
  }

  // ---- discovery + tiering ------------------------------------------------
  function handleDiscovery(snap, dt) {
    var ph = snap.phenomenon;
    var id = ph && ph.id ? ph.id : null;

    var nameKey = id || (activeOrder.length ? "solo:" + activeOrder.slice().sort().join(",") : "empty");
    if (nameKey !== lastNameKey) { lastNameKey = nameKey; swapNameplate(ph); }

    if (id && !memory.discovered[id]) {
      if (dwellId === id) { dwellT += dt; if (dwellT > 0.35) { fireDiscovery(ph); dwellT = 0; } }
      else { dwellId = id; dwellT = 0; }
    } else { dwellId = null; dwellT = 0; }
  }

  function fireDiscovery(ph) {
    var greater = activeOrder.length >= 3;
    memory.discovered[ph.id] = { n: ph.name, k: activeOrder.length, m: !!ph.isMarquee };
    saveMemory();

    if (dom.discKicker) dom.discKicker.textContent = greater ? "❂ greater wonder" : (ph.isMarquee ? "✢ a known wonder" : "✦ discovered");
    dom.discName.textContent = ph.name;
    dom.discPraise.textContent = greater ? pick(GREAT_PRAISE) : pick(PRAISE);
    dom.disc.classList.toggle("greater", greater);
    dom.disc.classList.remove("hidden");
    void dom.disc.offsetWidth;
    dom.disc.classList.add("show");
    clearTimeout(fireDiscovery._t);
    fireDiscovery._t = setTimeout(function () {
      dom.disc.classList.remove("show");
      setTimeout(function () { dom.disc.classList.add("hidden"); }, 450);
    }, greater ? 2100 : 1700);

    mainEvents.push({
      type: "discovery", name: ph.name, tier: greater ? "greater" : "normal",
      x: pointer.x || window.innerWidth / 2, y: pointer.y || window.innerHeight / 2,
      age: 0, hue: greater ? 45 : (ph.isMarquee ? 285 : 200)
    });
    try { audio.event({ type: "discovery", marquee: !!ph.isMarquee || greater }); } catch (e) {}

    refreshProgress();
  }

  function swapNameplate(ph) {
    var name, sub, marquee = false;
    if (ph && ph.name) {
      name = ph.name; marquee = !!ph.isMarquee;
      sub = activeOrder.length >= 3 ? "a greater wonder" : (marquee ? "a known wonder" : "your own little law");
    } else if (activeOrder.length) {
      name = laws.nameStack(activeOrder.slice());
      sub = "one law stirring — combine two to discover";
    } else {
      name = "an empty, sleeping cosmos";
      sub = awakeningHint && nextLockedLaw() ? "flip a law · " + awakeningHint : "flip a law below. wake it up.";
    }
    dom.nameName.classList.add("swap");
    setTimeout(function () {
      dom.nameName.textContent = name;
      dom.nameName.classList.toggle("marquee", marquee);
      dom.nameSub.textContent = sub;
      dom.nameName.classList.remove("swap");
    }, 180);
  }

  // ---- Awakening track ----------------------------------------------------
  function advanceLiveliness(snap, dt) {
    liveProgress += (liveTarget - liveProgress) * Math.min(1, dt * 1.5);
    applyLiveCss(liveProgress);
  }
  var LIVE_LABELS = [[0.04, "asleep"], [0.18, "stirring"], [0.4, "waking"], [0.65, "humming"], [0.88, "alive"], [2, "radiant"]];
  function applyLiveCss(v) {
    document.documentElement.style.setProperty("--liveliness", v.toFixed(3));
    document.documentElement.style.setProperty("--accent-h", (265 + 60 * v).toFixed(0));
    document.body.dataset.state = labelFor(v);
    if (dom.liveLabel) dom.liveLabel.textContent = labelFor(v) + (awakeningHint ? " · " + awakeningHint : "");
  }
  function labelFor(v) { for (var i = 0; i < LIVE_LABELS.length; i++) if (v < LIVE_LABELS[i][0]) return LIVE_LABELS[i][1]; return "radiant"; }

  // ---- transient events + toast ------------------------------------------
  function ageEvents(dt) {
    for (var i = mainEvents.length - 1; i >= 0; i--) {
      mainEvents[i].age += dt;
      if (mainEvents[i].age > 1.8) mainEvents.splice(i, 1);
    }
    return mainEvents;
  }
  function toast(text, hue, ms) {
    if (!dom.toast) return;
    dom.toast.textContent = text;
    dom.toast.style.setProperty("--toast-h", hue == null ? 265 : hue);
    dom.toast.classList.remove("hidden"); void dom.toast.offsetWidth; dom.toast.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      dom.toast.classList.remove("show");
      setTimeout(function () { dom.toast.classList.add("hidden"); }, 450);
    }, ms || 2000);
  }

  // ---- persistence --------------------------------------------------------
  function loadMemory() {
    var base = { discovered: {}, pins: [null, null, null], visits: 0, unlockSeen: {}, requestsDone: 0 };
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      var m = JSON.parse(raw);
      m.discovered = m.discovered || {};
      // Migrate v1 string discoveries -> richer {n,k,m} objects.
      Object.keys(m.discovered).forEach(function (id) {
        if (typeof m.discovered[id] === "string") {
          m.discovered[id] = { n: m.discovered[id], k: 2, m: /(^|[-])marquee/.test(id) || id.indexOf("marquee") === 0 };
        }
      });
      m.pins = (m.pins && m.pins.length === 3) ? m.pins : [null, null, null];
      m.visits = m.visits || 0;
      m.unlockSeen = m.unlockSeen || {};
      m.requestsDone = m.requestsDone || 0;
      return m;
    } catch (e) { return base; }
  }
  function saveMemory() {
    try { memory.lastVisit = new Date().toISOString(); localStorage.setItem(STORE_KEY, JSON.stringify(memory)); } catch (e) {}
  }

  // ---- copy banks ---------------------------------------------------------
  var PRAISE = [
    "the universe shivers with delight.", "something out there approves.",
    "you have made a small impossible thing.", "the void blinks, surprised.",
    "that shouldn't work. it does.", "a new word had to be invented for it.",
    "gravity files a polite complaint.", "somewhere, a star takes notes.",
    "the dark leans in, curious.", "you broke it, beautifully."
  ];
  var GREAT_PRAISE = [
    "three laws, one impossible thing.", "the cosmos didn't know it could do that.",
    "a wonder beyond its own rules.", "you are getting dangerously good at this.",
    "reality applauds, quietly.", "this one goes in the deep part of the Almanac."
  ];

  // ---- helpers ------------------------------------------------------------
  function byId(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }); }
  function shorten(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function hueOf(color, fallback) {
    if (typeof fallback === "number") return fallback;
    if (typeof color === "number") return color;
    var h = hexToHue(color); return h == null ? 265 : h;
  }
  function hexToHue(hex) {
    if (!hex || hex[0] !== "#") return null;
    var s = hex.slice(1);
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    var r = parseInt(s.slice(0, 2), 16) / 255, g = parseInt(s.slice(2, 4), 16) / 255, b = parseInt(s.slice(4, 6), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d === 0) h = 0;
    else if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60); if (h < 0) h += 360; return h;
  }

  /* =========================================================================
     FALLBACKS — used only if a peer module is absent. Real laws.js / sim.js /
     audio.js (loaded first) win. Kept genuinely playable, now incl. v2 laws.
     ===================================================================== */
  function installFallbacks() {
    if (!LB.laws) LB.laws = makeFallbackLaws();
    if (!LB.sim) LB.sim = makeFallbackSim();
    if (!LB.audio) LB.audio = makeFallbackAudio();
    if (!LB.render) LB.render = { init: function () {}, resize: function () {}, draw: function () {} };
  }

  function makeFallbackLaws() {
    var defs = [
      { id: "gravity", name: "Gravity", glyph: "☻", color: "#7aa2ff", blurb: "pulls motes into wells", unlockAt: 0 },
      { id: "hunger", name: "Hunger", glyph: "✦", color: "#ffd166", blurb: "chases scattered light", unlockAt: 0 },
      { id: "echo", name: "Echo", glyph: "◠", color: "#9b8cff", blurb: "leaves delayed ghosts", unlockAt: 0 },
      { id: "orbit", name: "Orbit", glyph: "◯", color: "#6be4c7", blurb: "circles its nearest kin", unlockAt: 0 },
      { id: "mischief", name: "Mischief", glyph: "⚡", color: "#ff8db4", blurb: "a few motes disobey", unlockAt: 0 },
      { id: "bloom", name: "Bloom", glyph: "❀", color: "#ff9ecd", blurb: "stable clusters blossom", unlockAt: 4 },
      { id: "memory", name: "Memory", glyph: "⟲", color: "#b9a3ff", blurb: "the swarm drifts home", unlockAt: 9 },
      { id: "time", name: "Time", glyph: "⧖", color: "#86e1ff", blurb: "warps the speed of things", unlockAt: 15 }
    ];
    var marquee = [
      { lawSet: ["gravity", "hunger"], name: "Snack Moons", lore: "little worlds that nibble." },
      { lawSet: ["echo", "mischief"], name: "The Copycats", lore: "every prank, twice." },
      { lawSet: ["orbit", "echo"], name: "Ghost Carousels", lore: "a ride for things no longer here." },
      { lawSet: ["gravity", "orbit"], name: "Doom Spirals", lore: "down is just another way to fall in love." },
      { lawSet: ["hunger", "mischief"], name: "Feral Sparks", lore: "they will not be told what to do." },
      { lawSet: ["bloom", "hunger"], name: "Orchard of Appetites", lore: "hungry flowers, forever almost-full." },
      { lawSet: ["memory", "echo"], name: "Déjà Vu", lore: "you have read this sentence before." },
      { lawSet: ["time", "orbit"], name: "Slow Carousels", lore: "a waltz at the speed of honey." },
      { lawSet: ["bloom", "orbit"], name: "Flower Clocks", lore: "petals tell a time that doesn't exist." },
      { lawSet: ["memory", "gravity"], name: "Homesick Stones", lore: "heavy things, always trying to go back." }
    ];
    var bank = {
      gravity: { adj: ["heavy", "sunken", "leaden", "collapsing"], noun: ["well", "anvil", "tide", "grave"] },
      hunger: { adj: ["starving", "greedy", "ravenous", "bright"], noun: ["feast", "crumb", "ember", "maw"] },
      echo: { adj: ["haunted", "doubled", "fading", "long-gone"], noun: ["ghost", "echo", "memory", "afterimage"] },
      orbit: { adj: ["circling", "dizzy", "bound", "eternal"], noun: ["carousel", "ring", "waltz", "moon"] },
      mischief: { adj: ["unruly", "feral", "giggling", "rogue"], noun: ["prank", "spark", "rascal", "riot"] },
      bloom: { adj: ["blooming", "petalled", "verdant", "budding"], noun: ["garden", "blossom", "orchard", "bouquet"] },
      memory: { adj: ["remembered", "nostalgic", "fossil", "homesick"], noun: ["memory", "fossil", "homestead", "keepsake"] },
      time: { adj: ["slow", "frozen", "quickening", "timeless"], noun: ["hourglass", "clockwork", "moment", "epoch"] }
    };
    function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h; }
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function nameStack(ids) {
      ids = (ids || []).slice().sort();
      if (!ids.length) return "an empty, sleeping cosmos";
      var seed = hash(ids.join("+"));
      var a = bank[ids[0]] || bank.gravity, b = bank[ids[ids.length - 1]] || a;
      var adj = a.adj[seed % a.adj.length], noun = b.noun[(seed >> 3) % b.noun.length], noun2 = a.noun[(seed >> 6) % a.noun.length];
      var tmpl = seed % 4;
      if (tmpl === 0) return "The " + cap(adj) + " " + cap(noun);
      if (tmpl === 1) return cap(noun) + " of the " + adj + " " + noun2;
      if (tmpl === 2) return cap(adj) + " " + cap(noun) + "s";
      return "Where " + cap(noun2) + "s Go " + cap(adj);
    }
    function setEq(a, b) { return a.length === b.length && a.slice().sort().join(",") === b.slice().sort().join(","); }
    function phenomenonFor(ids) {
      ids = (ids || []).filter(Boolean);
      if (ids.length < 2) return null;
      var id = ids.slice().sort().join("+");
      if (ids.length === 2) for (var i = 0; i < marquee.length; i++)
        if (setEq(marquee[i].lawSet, ids)) return { id: "marquee+" + id, name: marquee[i].name, isMarquee: true, tags: ids.slice() };
      return { id: "stack+" + id, name: nameStack(ids), isMarquee: false, tags: ids.slice() };
    }
    return { defs: defs, marquee: marquee, phenomenonFor: phenomenonFor, nameStack: nameStack };
  }

  function makeFallbackSim() {
    var motes = [], crumbs = [], W = 0, H = 0, active = [], ptr = { x: 0, y: 0, down: false };
    var lawColor = {};
    function init(cfg) {
      W = cfg.width; H = cfg.height;
      (LB.laws.defs || []).forEach(function (d) { lawColor[d.id] = hexToHue(d.color) || 265; });
      var n = cfg.count || 220; motes = [];
      for (var i = 0; i < n; i++) {
        var x = Math.random() * W, y = Math.random() * H;
        motes.push({ x: x, y: y, vx: (Math.random() - 0.5) * 12, vy: (Math.random() - 0.5) * 12,
          hue: 250, size: 1.6 + Math.random() * 1.8, energy: 0.5, age: 0,
          mood: Math.random() < 0.16 ? "mischief" : "calm", hist: [], ghost: null, home: { x: x, y: y } });
      }
    }
    function resize(w, h) { W = w; H = h; }
    function setControls(c) {
      active = c.active || []; ptr = c.pointer || ptr;
      if (c.addCrumb && ptr) crumbs.push({ x: ptr.x, y: ptr.y, life: 1 });
    }
    function has(id) { for (var i = 0; i < active.length; i++) if (active[i].id === id) return active[i].intensity; return 0; }
    function step(dt) {
      var gI = has("gravity"), huI = has("hunger"), eI = has("echo"), oI = has("orbit"), mI = has("mischief"),
          bI = has("bloom"), meI = has("memory"), tI = has("time");
      if (tI) dt = dt * (0.3 + tI * 1.5);     // Time warps the clock
      var cx = W / 2, cy = H / 2;
      for (var c = crumbs.length - 1; c >= 0; c--) { crumbs[c].life -= dt * 0.25; if (crumbs[c].life <= 0) crumbs.splice(c, 1); }
      for (var i = 0; i < motes.length; i++) {
        var p = motes[i], ax = 0, ay = 0, rebel = (mI && p.mood === "mischief") ? -1 : 1;
        var moodSet = false;
        if (gI) { var wx = ptr.down ? ptr.x : cx, wy = ptr.down ? ptr.y : cy, dx = wx - p.x, dy = wy - p.y, dl = Math.sqrt(dx * dx + dy * dy) + 0.01, f = gI * 26 * rebel; ax += dx / dl * f; ay += dy / dl * f; }
        if (huI && crumbs.length) {
          var best = null, bd = 1e9;
          for (var k = 0; k < crumbs.length; k++) { var ex = crumbs[k].x - p.x, ey = crumbs[k].y - p.y, d2 = ex * ex + ey * ey; if (d2 < bd) { bd = d2; best = crumbs[k]; } }
          if (best) { var bl = Math.sqrt(bd) + 0.01; ax += (best.x - p.x) / bl * huI * 60 * rebel; ay += (best.y - p.y) / bl * huI * 60 * rebel; if (bl < 22) best.life -= dt * 0.8; }
        }
        if (oI) { var ox = p.x - cx, oy = p.y - cy; ax += -oy * oI * 0.9 * rebel; ay += ox * oI * 0.9 * rebel; ax += -ox * oI * 0.4; ay += -oy * oI * 0.4; }
        if (meI) { var hx = p.home.x - p.x, hy = p.home.y - p.y; ax += hx * meI * 0.6; ay += hy * meI * 0.6; p.ghost = p.home; p.mood = "memory"; moodSet = true; }
        p.vx += ax * dt; p.vy += ay * dt;
        p.vx += (Math.random() - 0.5) * 6 * dt; p.vy += (Math.random() - 0.5) * 6 * dt;
        p.vx *= 0.92; p.vy *= 0.92;
        p.x += p.vx * dt * 60; p.y += p.vy * dt * 60;
        if (p.x < -20) p.x = W + 20; if (p.x > W + 20) p.x = -20; if (p.y < -20) p.y = H + 20; if (p.y > H + 20) p.y = -20;
        var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
        if (bI && sp < 1.4) { p.size += (4.5 - p.size) * 0.04 * bI; p.bloom = Math.min(1, (p.bloom || 0) + 0.05); p.mood = "bloom"; moodSet = true; }
        else { p.size += (2.2 - p.size) * 0.03; if (p.bloom) p.bloom *= 0.9; }
        if (eI && !moodSet) { p.hist.push({ x: p.x, y: p.y }); if (p.hist.length > 24) p.hist.shift(); p.ghost = p.hist[0]; }
        else if (!meI) { if (!eI) { p.ghost = null; if (p.hist.length) p.hist.length = 0; } }
        if (!moodSet) p.mood = mI && p.mood === "mischief" ? "mischief" : "drift";
        p.energy += (Math.min(1, 0.3 + sp * 0.06) - p.energy) * 0.1;
        p.hue += angDiff(p.hue, blendHue()) * 0.06; p.age += dt;
      }
    }
    function blendHue() {
      if (!active.length) return 250;
      var x = 0, y = 0; active.forEach(function (a) { var h = (lawColor[a.id] || 265) * Math.PI / 180; x += Math.cos(h); y += Math.sin(h); });
      var ang = Math.atan2(y, x) * 180 / Math.PI; if (ang < 0) ang += 360; return ang;
    }
    function angDiff(a, b) { return ((b - a + 540) % 360) - 180; }
    function liveliness() {
      var s = 0; for (var i = 0; i < motes.length; i++) s += Math.sqrt(motes[i].vx * motes[i].vx + motes[i].vy * motes[i].vy);
      s /= Math.max(1, motes.length); return Math.min(1, active.length / 3 * 0.5 + Math.min(0.5, s * 0.06));
    }
    function snapshot() {
      var ids = active.map(function (a) { return a.id; });
      return { motes: motes, crumbs: crumbs, active: active, phenomenon: LB.laws.phenomenonFor(ids), liveliness: liveliness(), events: [] };
    }
    return { init: init, resize: resize, setControls: setControls, step: step, snapshot: snapshot };
  }

  function makeFallbackAudio() {
    var ctx = null, master = null, drones = {};
    function init() { if (ctx) return; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = 0.12; master.connect(ctx.destination); } catch (e) { ctx = null; } }
    var FREQ = { gravity: 110, hunger: 220, echo: 164, orbit: 146, mischief: 277, bloom: 196, memory: 130, time: 98 };
    function setActive(a) {
      if (!ctx) return; var want = {}; (a || []).forEach(function (x) { want[x.id] = x.intensity; });
      Object.keys(want).forEach(function (id) {
        if (!drones[id]) { var o = ctx.createOscillator(), g = ctx.createGain(); o.type = id === "mischief" ? "sawtooth" : "sine"; o.frequency.value = FREQ[id] || 180; g.gain.value = 0; o.connect(g); g.connect(master); o.start(); drones[id] = { o: o, g: g }; }
        drones[id].g.gain.setTargetAtTime(0.05 * (want[id] || 0.6), ctx.currentTime, 0.3);
      });
      Object.keys(drones).forEach(function (id) { if (!want[id]) drones[id].g.gain.setTargetAtTime(0, ctx.currentTime, 0.2); });
    }
    function event(evt) {
      if (!ctx) return; var o = ctx.createOscillator(), g = ctx.createGain(); o.type = "triangle";
      o.frequency.setValueAtTime(evt && evt.marquee ? 660 : 520, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      g.gain.setValueAtTime(0.18, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + 0.55);
    }
    return { init: init, setActive: setActive, event: event };
  }
})();
