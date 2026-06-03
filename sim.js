(function () {
  "use strict";

  var root = window.LAWBOX || (window.LAWBOX = {});

  var state = {
    width: 1,
    height: 1,
    time: 0,
    motes: [],
    crumbs: [],
    active: [],
    pointer: { x: 0, y: 0, down: false },
    phenomenon: null,
    previousPhenomenonId: null,
    memoryAnchors: [],
    events: [],
    liveliness: 0,
  };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isFiniteNumber(value) {
    return typeof value === "number" && isFinite(value);
  }

  function normalizeActive(active) {
    var defs = root.laws && Array.isArray(root.laws.defs) ? root.laws.defs : [];
    var known = {};
    var byId = {};
    var seen = {};
    var incoming = [];
    var previousOrder = state.active.map(function (law) {
      return law.id;
    });

    defs.forEach(function (law) {
      if (law && law.id) {
        known[law.id] = true;
      }
    });

    if (!Array.isArray(active)) {
      return incoming;
    }

    active.forEach(function (item) {
      var id = typeof item === "string" ? item : item && item.id;
      var intensity = typeof item === "string" ? 1 : Number(item && item.intensity);

      if (!known[id] || seen[id]) {
        return;
      }

      seen[id] = true;
      byId[id] = {
        id: id,
        intensity: clamp(isFiniteNumber(intensity) ? intensity : 1, 0, 1),
      };
      incoming.push(id);
    });

    var ordered = [];

    previousOrder.forEach(function (id) {
      if (byId[id]) {
        ordered.push(id);
      }
    });

    incoming.forEach(function (id) {
      if (ordered.indexOf(id) === -1) {
        ordered.push(id);
      }
    });

    return ordered.slice(Math.max(0, ordered.length - 3)).map(function (id) {
      return byId[id];
    });
  }

  function hasLaw(id) {
    return state.active.some(function (law) {
      return law.id === id && law.intensity > 0;
    });
  }

  function lawIntensity(id) {
    for (var i = 0; i < state.active.length; i += 1) {
      if (state.active[i].id === id) {
        return state.active[i].intensity;
      }
    }
    return 0;
  }

  function seededUnit(index, salt) {
    var x = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  function createMote(index, width, height) {
    var angle = seededUnit(index, 3) * Math.PI * 2;
    var speed = 18 + seededUnit(index, 5) * 28;
    return {
      x: seededUnit(index, 1) * width,
      y: seededUnit(index, 2) * height,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      hue: 205 + seededUnit(index, 4) * 120,
      size: 2.2 + seededUnit(index, 6) * 2.8,
      energy: 0.35 + seededUnit(index, 7) * 0.45,
      age: seededUnit(index, 8) * 10,
      mood: "drift",
      ghost: undefined,
      bloom: 0,
      fossil: undefined,
      rebel: seededUnit(index, 9) > 0.78,
    };
  }

  function resize(width, height) {
    var nextWidth = Math.max(1, Number(width) || state.width || 1);
    var nextHeight = Math.max(1, Number(height) || state.height || 1);
    var sx = nextWidth / state.width;
    var sy = nextHeight / state.height;

    state.motes.forEach(function (mote) {
      mote.x *= sx;
      mote.y *= sy;
      if (mote.ghost) {
        mote.ghost.x *= sx;
        mote.ghost.y *= sy;
      }
    });

    state.crumbs.forEach(function (crumb) {
      crumb.x *= sx;
      crumb.y *= sy;
    });

    state.width = nextWidth;
    state.height = nextHeight;
    state.pointer.x = clamp(state.pointer.x, 0, nextWidth);
    state.pointer.y = clamp(state.pointer.y, 0, nextHeight);
  }

  function init(options) {
    options = options || {};
    state.width = Math.max(1, Number(options.width) || 800);
    state.height = Math.max(1, Number(options.height) || 520);
    state.time = 0;
    state.crumbs = [];
    state.active = [];
    state.pointer = { x: state.width / 2, y: state.height / 2, down: false };
    state.phenomenon = null;
    state.previousPhenomenonId = null;
    state.memoryAnchors = [];
    state.events = [];
    state.liveliness = 0;

    var count = clamp(Math.round(Number(options.count) || 72), 8, 320);
    state.motes = [];
    for (var i = 0; i < count; i += 1) {
      state.motes.push(createMote(i, state.width, state.height));
    }
  }

  function setControls(controls) {
    controls = controls || {};
    state.active = normalizeActive(controls.active);

    if (controls.pointer) {
      state.pointer = {
        x: clamp(Number(controls.pointer.x) || 0, 0, state.width),
        y: clamp(Number(controls.pointer.y) || 0, 0, state.height),
        down: Boolean(controls.pointer.down),
      };
    }

    if (controls.addCrumb && isFiniteNumber(state.pointer.x) && isFiniteNumber(state.pointer.y)) {
      state.crumbs.push({
        x: state.pointer.x,
        y: state.pointer.y,
        life: 1,
        pulse: 0.85 + 0.3 * Math.sin(state.time * 4),
      });
    }

    if (state.crumbs.length > 36) {
      state.crumbs = state.crumbs.slice(state.crumbs.length - 36);
    }
  }

  function nearestCrumb(mote) {
    var nearest = null;
    var nearestDistance = Infinity;

    for (var i = 0; i < state.crumbs.length; i += 1) {
      var crumb = state.crumbs[i];
      var dx = crumb.x - mote.x;
      var dy = crumb.y - mote.y;
      var distance = dx * dx + dy * dy;
      if (distance < nearestDistance) {
        nearest = crumb;
        nearestDistance = distance;
      }
    }

    return nearest;
  }

  function applyGravity(mote, intensity, dt) {
    var targetX = state.pointer.down ? state.pointer.x : state.width * (0.5 + 0.25 * Math.sin(state.time * 0.45));
    var targetY = state.pointer.down ? state.pointer.y : state.height * (0.55 + 0.22 * Math.cos(state.time * 0.33));
    var dx = targetX - mote.x;
    var dy = targetY - mote.y;
    var distance = Math.sqrt(dx * dx + dy * dy) + 30;
    var force = (260 * intensity) / distance;

    mote.vx += (dx / distance) * force * dt * 60;
    mote.vy += (dy / distance) * force * dt * 60 + 8 * intensity * dt;
    mote.energy += 0.08 * intensity * dt;
    mote.mood = "heavy";
  }

  function applyHunger(mote, intensity, dt) {
    var crumb = nearestCrumb(mote);
    var targetX = crumb ? crumb.x : state.width * (0.5 + 0.42 * Math.sin(state.time * 0.7));
    var targetY = crumb ? crumb.y : state.height * (0.5 + 0.28 * Math.cos(state.time * 0.53));
    var dx = targetX - mote.x;
    var dy = targetY - mote.y;
    var distance = Math.sqrt(dx * dx + dy * dy) + 20;
    var force = crumb ? 160 : 44;

    mote.vx += (dx / distance) * force * intensity * dt * 60;
    mote.vy += (dy / distance) * force * intensity * dt * 60;
    mote.energy += (crumb ? 0.16 : 0.04) * intensity * dt;
    mote.mood = "hungry";

    if (crumb && distance < 28) {
      crumb.life -= 0.015 * intensity * dt;
      mote.size = clamp(mote.size + 0.018 * intensity, 2, 7.5);
    }
  }

  function applyEcho(mote, intensity) {
    var previousGhost = mote.ghost || { x: mote.x, y: mote.y };
    mote.ghost = {
      x: previousGhost.x + (mote.x - previousGhost.x) * (0.08 + 0.12 * intensity),
      y: previousGhost.y + (mote.y - previousGhost.y) * (0.08 + 0.12 * intensity),
    };
    mote.energy += 0.01 * intensity;
    if (mote.mood === "drift") {
      mote.mood = "echo";
    }
  }

  function applyOrbit(mote, index, intensity, dt) {
    if (state.motes.length < 2) {
      return;
    }

    var neighbor = null;
    var nearestDistance = Infinity;

    for (var i = 0; i < state.motes.length; i += 1) {
      if (i === index) {
        continue;
      }

      var candidate = state.motes[i];
      var ndx = candidate.x - mote.x;
      var ndy = candidate.y - mote.y;
      var candidateDistance = ndx * ndx + ndy * ndy;
      if (candidateDistance < nearestDistance) {
        nearestDistance = candidateDistance;
        neighbor = candidate;
      }
    }

    if (!neighbor) {
      return;
    }

    var dx = neighbor.x - mote.x;
    var dy = neighbor.y - mote.y;
    var distance = Math.sqrt(dx * dx + dy * dy) + 0.01;
    var desired = 58 + 22 * Math.sin(index + state.time);
    var radial = (distance - desired) * 0.015 * intensity;
    var tangential = 52 * intensity;

    mote.vx += ((dx / distance) * radial + (-dy / distance) * tangential) * dt * 60;
    mote.vy += ((dy / distance) * radial + (dx / distance) * tangential) * dt * 60;
    mote.energy += 0.05 * intensity * dt;
    mote.mood = "orbit";
  }

  function applyMischief(mote, index, intensity, dt) {
    var rebelNow = mote.rebel || (index + Math.floor(state.time * 3)) % 9 === 0;
    if (!rebelNow) {
      return;
    }

    var jitter = 90 + 40 * Math.sin(state.time * 2 + index);
    mote.vx += Math.sin(state.time * 6.7 + index) * jitter * intensity * dt;
    mote.vy += Math.cos(state.time * 5.9 + index * 0.6) * jitter * intensity * dt;
    mote.hue = 345 + 18 * Math.sin(state.time * 4 + index);
    mote.energy = clamp(mote.energy + 0.22 * intensity * dt, 0, 1.3);
    mote.mood = "mischief";
  }

  function applyBloom(mote, index, intensity, dt) {
    var clusterCount = 0;
    var pullX = 0;
    var pullY = 0;
    var radius = 62;

    for (var i = 0; i < state.motes.length; i += 1) {
      if (i === index) {
        continue;
      }

      var other = state.motes[i];
      var dx = other.x - mote.x;
      var dy = other.y - mote.y;
      var distanceSquared = dx * dx + dy * dy;
      if (distanceSquared < radius * radius) {
        clusterCount += 1;
        pullX += dx;
        pullY += dy;
      }
    }

    if (clusterCount >= 2) {
      mote.bloom = clamp(mote.bloom + intensity * dt * (0.7 + clusterCount * 0.08), 0, 1);
      mote.size = clamp(mote.size + mote.bloom * 0.06 * intensity, 2.4, 8.4);
      mote.hue += (315 - mote.hue) * 0.018 * intensity;
      mote.energy = clamp(mote.energy + 0.12 * intensity * dt, 0, 1.45);
      mote.mood = "bloom";

      mote.vx += (pullX / clusterCount) * 0.002 * intensity * dt * 60;
      mote.vy += (pullY / clusterCount) * 0.002 * intensity * dt * 60;
    } else {
      mote.bloom = clamp(mote.bloom - dt * 0.18, 0, 1);
    }
  }

  function ensureMemoryAnchors() {
    if (state.memoryAnchors.length === state.motes.length) {
      return;
    }

    var cx = state.width / 2;
    var cy = state.height / 2;
    var maxRadius = Math.min(state.width, state.height) * 0.34;

    state.memoryAnchors = state.motes.map(function (_mote, index) {
      var t = index / Math.max(1, state.motes.length);
      var angle = t * Math.PI * 2 * 2.5;
      var radius = maxRadius * Math.sqrt(t);
      return {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      };
    });
  }

  function applyMemory(mote, index, intensity, dt) {
    ensureMemoryAnchors();

    var anchor = state.memoryAnchors[index];
    if (!anchor) {
      return;
    }

    var dx = anchor.x - mote.x;
    var dy = anchor.y - mote.y;
    var distance = Math.sqrt(dx * dx + dy * dy) + 1;
    var pull = Math.min(80, distance * 0.28) * intensity;
    var previousFossil = mote.fossil || mote.ghost || { x: mote.x, y: mote.y };

    mote.vx += (dx / distance) * pull * dt;
    mote.vy += (dy / distance) * pull * dt;
    mote.fossil = {
      x: previousFossil.x + (anchor.x - previousFossil.x) * (0.025 + intensity * 0.04),
      y: previousFossil.y + (anchor.y - previousFossil.y) * (0.025 + intensity * 0.04),
    };
    mote.ghost = {
      x: mote.fossil.x,
      y: mote.fossil.y,
    };
    mote.hue += (155 - mote.hue) * 0.012 * intensity;
    mote.energy = clamp(mote.energy + 0.04 * intensity * dt, 0, 1.35);
    mote.mood = "memory";
  }

  function timeScale() {
    var intensity = lawIntensity("time");
    if (!intensity) {
      return 1;
    }

    return 0.35 + intensity * 1.85;
  }

  function applyCombo(mote, index, dt) {
    if (!state.phenomenon || !state.phenomenon.isMarquee) {
      return;
    }

    var name = state.phenomenon.name;
    var cx = state.width / 2;
    var cy = state.height / 2;
    var dx = cx - mote.x;
    var dy = cy - mote.y;
    var distance = Math.sqrt(dx * dx + dy * dy) + 1;
    var wave = Math.sin(state.time * 2.4 + index * 0.7);

    if (name === "Snack Moons") {
      mote.size = clamp(mote.size + 0.012, 2.3, 8);
      mote.hue = 48 + wave * 10;
    } else if (name === "The Copycats") {
      mote.ghost = {
        x: mote.x - mote.vx * 0.12 + wave * 6,
        y: mote.y - mote.vy * 0.12 - wave * 6,
      };
    } else if (name === "Ghost Carousels") {
      mote.vx += (-dy / distance) * 18 * dt * 60;
      mote.vy += (dx / distance) * 18 * dt * 60;
      mote.hue = 172 + index * 3;
    } else if (name === "Doom Spirals") {
      mote.vx += (dx / distance - dy / distance) * 15 * dt * 60;
      mote.vy += (dy / distance + dx / distance) * 15 * dt * 60;
      mote.hue = 220 + wave * 28;
    } else if (name === "Feral Sparks") {
      mote.vx += Math.sin(index * 3 + state.time * 9) * 42 * dt;
      mote.vy += Math.cos(index * 2 + state.time * 8) * 42 * dt;
      mote.hue = 350 + wave * 18;
    } else if (name === "Planet Flowers") {
      mote.bloom = clamp((mote.bloom || 0) + 0.03, 0, 1);
      mote.size = clamp(mote.size + 0.018, 2.4, 8.8);
      mote.hue = 310 + wave * 18;
    } else if (name === "Ancestral Choir") {
      mote.ghost = {
        x: mote.x - mote.vx * 0.2 + Math.sin(index) * 10,
        y: mote.y - mote.vy * 0.2 + Math.cos(index) * 10,
      };
      mote.hue = 150 + wave * 16;
    } else if (name === "Clock Riots") {
      mote.vx += Math.sin(state.time * 14 + index) * 35 * dt;
      mote.vy += Math.cos(state.time * 13 + index) * 35 * dt;
      mote.hue = 355 + wave * 20;
    } else if (name === "Nectar Frenzy") {
      mote.bloom = clamp((mote.bloom || 0) + 0.02, 0, 1);
      mote.size = clamp(mote.size + 0.014, 2.4, 8.2);
      mote.hue = 52 + wave * 28;
    } else if (name === "Hourglass Rings") {
      mote.vx += (-dy / distance) * (12 + wave * 8) * dt * 60;
      mote.vy += (dx / distance) * (12 + wave * 8) * dt * 60;
      mote.hue = 12 + wave * 18;
    }
  }

  function contain(mote) {
    var bounce = -0.72;
    var pad = mote.size;

    if (mote.x < pad) {
      mote.x = pad;
      mote.vx *= bounce;
    } else if (mote.x > state.width - pad) {
      mote.x = state.width - pad;
      mote.vx *= bounce;
    }

    if (mote.y < pad) {
      mote.y = pad;
      mote.vy *= bounce;
    } else if (mote.y > state.height - pad) {
      mote.y = state.height - pad;
      mote.vy *= bounce;
    }
  }

  function updatePhenomenon(dt) {
    var ids = state.active.map(function (law) {
      return law.id;
    });
    var next = root.laws && root.laws.phenomenonFor ? root.laws.phenomenonFor(ids) : null;
    state.phenomenon = next;

    if (next && next.id !== state.previousPhenomenonId) {
      state.previousPhenomenonId = next.id;
      state.liveliness = clamp(state.liveliness + (next.isMarquee ? 0.18 : 0.11), 0, 1);
      state.events.push({
        type: "phenomenon",
        name: next.name,
        x: state.width * 0.5,
        y: state.height * 0.42,
        age: 0,
      });
    } else if (!next) {
      state.previousPhenomenonId = null;
    }

    state.events.forEach(function (event) {
      event.age += dt;
    });
    state.events = state.events.filter(function (event) {
      return event.age < 1.4;
    });
  }

  function step(dt) {
    dt = clamp(Number(dt) || 1 / 60, 1 / 240, 1 / 20) * timeScale();
    state.time += dt;

    updatePhenomenon(dt);

    var gravity = lawIntensity("gravity");
    var hunger = lawIntensity("hunger");
    var echo = lawIntensity("echo");
    var orbit = lawIntensity("orbit");
    var mischief = lawIntensity("mischief");
    var bloom = lawIntensity("bloom");
    var memory = lawIntensity("memory");
    var time = lawIntensity("time");
    var calm = 0.992 - state.liveliness * 0.008;

    state.crumbs.forEach(function (crumb) {
      crumb.life -= dt * 0.18;
      crumb.pulse = 0.7 + 0.3 * Math.sin(state.time * 5 + crumb.x * 0.01);
    });
    state.crumbs = state.crumbs.filter(function (crumb) {
      return crumb.life > 0;
    });

    state.motes.forEach(function (mote, index) {
      mote.age += dt;
      mote.mood = "drift";
      mote.energy = clamp(mote.energy * 0.994 + 0.02 * state.liveliness, 0.05, 1.4);
      mote.size += (3.4 + mote.energy * 1.7 - mote.size) * 0.012;

      var drift = 10 + state.liveliness * 18;
      mote.vx += Math.sin(state.time * 1.7 + index * 1.31) * drift * dt;
      mote.vy += Math.cos(state.time * 1.3 + index * 1.17) * drift * dt;

      if (gravity) {
        applyGravity(mote, gravity, dt);
      }
      if (hunger) {
        applyHunger(mote, hunger, dt);
      }
      if (orbit) {
        applyOrbit(mote, index, orbit, dt);
      }
      if (mischief) {
        applyMischief(mote, index, mischief, dt);
      }
      if (bloom) {
        applyBloom(mote, index, bloom, dt);
      } else {
        mote.bloom = clamp(mote.bloom - dt * 0.16, 0, 1);
      }
      if (memory) {
        applyMemory(mote, index, memory, dt);
      } else if (mote.fossil) {
        mote.fossil.x += (mote.x - mote.fossil.x) * 0.018;
        mote.fossil.y += (mote.y - mote.fossil.y) * 0.018;
      }
      if (time) {
        mote.hue += Math.sin(state.time * 3 + index) * time * 0.22;
        if (mote.mood === "drift") {
          mote.mood = "time";
        }
      }
      if (echo) {
        applyEcho(mote, echo);
      } else if (mote.ghost) {
        mote.ghost.x += (mote.x - mote.ghost.x) * 0.04;
        mote.ghost.y += (mote.y - mote.ghost.y) * 0.04;
      }

      applyCombo(mote, index, dt);

      mote.vx *= calm;
      mote.vy *= calm;
      mote.x += mote.vx * dt;
      mote.y += mote.vy * dt;
      mote.hue += Math.sin(state.time + index) * 0.06 + state.liveliness * 0.02;

      contain(mote);
    });

    if (!hasLaw("echo")) {
      state.motes.forEach(function (mote) {
        if (mote.ghost && Math.abs(mote.ghost.x - mote.x) + Math.abs(mote.ghost.y - mote.y) < 1) {
          mote.ghost = undefined;
        }
      });
    }
  }

  function copyMote(mote) {
    var copy = {
      x: mote.x,
      y: mote.y,
      vx: mote.vx,
      vy: mote.vy,
      hue: mote.hue,
      size: mote.size,
      energy: mote.energy,
      age: mote.age,
      mood: mote.mood,
    };
    if (mote.ghost) {
      copy.ghost = {
        x: mote.ghost.x,
        y: mote.ghost.y,
      };
    }
    if (mote.bloom) {
      copy.bloom = mote.bloom;
    }
    return copy;
  }

  function snapshot() {
    return {
      motes: state.motes.map(copyMote),
      crumbs: state.crumbs.map(function (crumb) {
        return {
          x: crumb.x,
          y: crumb.y,
          life: crumb.life,
        };
      }),
      active: state.active.map(function (law) {
        return {
          id: law.id,
          intensity: law.intensity,
        };
      }),
      phenomenon: state.phenomenon
        ? {
            id: state.phenomenon.id,
            name: state.phenomenon.name,
            isMarquee: state.phenomenon.isMarquee,
            lore: state.phenomenon.lore || "",
          }
        : null,
      liveliness: state.liveliness,
      events: state.events.map(function (event) {
        return {
          type: event.type,
          name: event.name,
          x: event.x,
          y: event.y,
          age: event.age,
        };
      }),
    };
  }

  root.sim = {
    init: init,
    resize: resize,
    setControls: setControls,
    step: step,
    snapshot: snapshot,
  };
})();
