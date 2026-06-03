/* ===========================================================================
   LAWBOX — render.js  (owner: claude)
   Pixels ONLY. Reads a sim snapshot; never mutates physics, never touches DOM
   beyond the one canvas it's handed. Built defensively: any missing field in
   the snapshot just means "draw a little less," never a crash.

   Public surface (coordinator contract):
     LAWBOX.render = { init(canvas), resize(w, h), draw(snapshot) }
   ========================================================================= */
(function () {
  "use strict";

  var canvas = null;
  var ctx = null;
  var W = 0, H = 0;          // CSS pixels (drawing space, shared with sim)
  var dpr = 1;
  var frame = 0;
  var stars = [];            // fixed backdrop, seeded once

  // --- soft glow sprite cache, keyed by quantized hue ----------------------
  var glowCache = {};
  function glowSprite(hue) {
    var key = Math.round(((hue % 360) + 360) % 360 / 12) * 12;
    if (glowCache[key]) return glowCache[key];
    var size = 64;
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var g = c.getContext("2d");
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, "hsla(" + key + ", 95%, 72%, 1)");
    grad.addColorStop(0.25, "hsla(" + key + ", 90%, 62%, 0.55)");
    grad.addColorStop(1.0, "hsla(" + key + ", 85%, 55%, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    glowCache[key] = c;
    return c;
  }

  function seedStars() {
    stars = [];
    var n = Math.round((W * H) / 9000);
    n = Math.max(40, Math.min(220, n));
    // Deterministic-ish scatter; no Math.random dependency on first frame look.
    var s = 1;
    function rnd() { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }
    for (var i = 0; i < n; i++) {
      stars.push({
        x: rnd() * W,
        y: rnd() * H,
        r: 0.4 + rnd() * 1.2,
        hue: 220 + rnd() * 80,
        tw: rnd() * Math.PI * 2,      // twinkle phase
        sp: 0.01 + rnd() * 0.03       // twinkle speed
      });
    }
  }

  function setSize(w, h) {
    W = Math.max(1, w | 0);
    H = Math.max(1, h | 0);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!canvas) return;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seedStars();
  }

  var api = {
    init: function (cnv) {
      canvas = cnv;
      ctx = canvas.getContext("2d", { alpha: false });
      setSize(window.innerWidth, window.innerHeight);
      // Paint the void once so frame 0 isn't a white flash.
      ctx.fillStyle = "#05050b";
      ctx.fillRect(0, 0, W, H);
    },

    resize: function (w, h) { setSize(w, h); },

    draw: function (snap) {
      if (!ctx) return;
      frame++;
      snap = snap || {};
      var life = clamp01(snap.liveliness);
      var motes = snap.motes || [];
      var crumbs = snap.crumbs || [];
      var events = snap.events || [];
      var active = snap.active || [];
      var timeI = 0;
      for (var ai = 0; ai < active.length; ai++) if (active[ai] && active[ai].id === "time") timeI = +active[ai].intensity || 0;

      // 1) Fade the previous frame into the void → motion trails.
      //    A touch longer-lived as the cosmos wakes, so it feels denser.
      var fade = 0.20 - 0.08 * life;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(" + bgRGB(life) + "," + fade.toFixed(3) + ")";
      ctx.fillRect(0, 0, W, H);

      ctx.globalCompositeOperation = "lighter";

      // 2) Nebula breath — a faint accent bloom that grows with liveliness.
      if (life > 0.01) {
        var nb = ctx.createRadialGradient(W * 0.5, H * 0.42, 0, W * 0.5, H * 0.42, Math.max(W, H) * 0.6);
        var nh = (265 + frame * 0.05) % 360;
        nb.addColorStop(0, "hsla(" + nh + ", 80%, 60%, " + (0.05 * life).toFixed(3) + ")");
        nb.addColorStop(1, "hsla(" + nh + ", 80%, 60%, 0)");
        ctx.fillStyle = nb;
        ctx.fillRect(0, 0, W, H);
      }

      // 3) Starfield — quiet at first, brighter as things wake.
      var starA = 0.10 + 0.45 * life;
      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        var tw = 0.55 + 0.45 * Math.sin(st.tw + frame * st.sp);
        ctx.globalAlpha = starA * tw;
        ctx.fillStyle = "hsl(" + st.hue + ", 70%, 85%)";
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, 6.2832);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 4) Light-crumbs (Hunger food) — small bright sparks that fade out.
      for (var c = 0; c < crumbs.length; c++) {
        var cr = crumbs[c];
        var cl = cr.life == null ? 1 : clamp01(cr.life);
        var spr = glowSprite(52);   // warm gold
        var cs = 10 + 8 * cl;
        ctx.globalAlpha = 0.8 * cl;
        ctx.drawImage(spr, cr.x - cs / 2, cr.y - cs / 2, cs, cs);
      }
      ctx.globalAlpha = 1;

      // 5) Motes — the swarm. Ghost first (under), then smear, then glow core.
      for (var m = 0; m < motes.length; m++) {
        var p = motes[m];
        if (!p) continue;
        var hue = p.hue == null ? 265 : p.hue;
        var energy = p.energy == null ? 0.85 : clamp01(p.energy);
        var size = p.size == null ? 2.2 : p.size;
        var spr2 = glowSprite(hue);

        // Echo ghost: a fainter twin trailing the mote's past.
        // Memory: the ghost IS the mote's remembered home — draw a faint tether.
        if (p.ghost) {
          if (p.mood === "memory") {
            ctx.globalAlpha = 0.10 * energy;
            ctx.strokeStyle = "hsla(" + hue + ", 80%, 72%, 1)";
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.ghost.x, p.ghost.y);
            ctx.stroke();
          }
          var gs = (size + 1.5) * 3.2;
          ctx.globalAlpha = 0.16 * energy;
          ctx.drawImage(spr2, p.ghost.x - gs / 2, p.ghost.y - gs / 2, gs, gs);
        }

        // Velocity smear: a short stroke for fast movers (gravity streaks, darts).
        var vx = p.vx || 0, vy = p.vy || 0;
        var speed = Math.sqrt(vx * vx + vy * vy);
        if (speed > 1.2) {
          var k = Math.min(6, speed * 0.6);
          ctx.strokeStyle = "hsla(" + hue + ", 90%, 68%, " + (0.18 * energy).toFixed(3) + ")";
          ctx.lineWidth = size * 0.9;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x - vx / speed * k, p.y - vy / speed * k);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }

        // Mischief rebels flicker a hotter, jumpier glow.
        var flick = 1;
        if (p.mood === "mischief") flick = 0.7 + 0.6 * Math.abs(Math.sin(frame * 0.4 + m));

        var draw = (size + 1.2) * 3.6;
        ctx.globalAlpha = Math.min(1, (0.35 + 0.65 * energy) * flick);
        ctx.drawImage(spr2, p.x - draw / 2, p.y - draw / 2, draw, draw);

        // Bloom: a little ring of petals around a blossoming mote.
        if (p.mood === "bloom") {
          var pb = p.bloom == null ? 1 : clamp01(p.bloom);
          var petals = 5;
          var pr = (size + 1.5) * 2.0 * (0.6 + pb);
          var ps = size * 2.4;
          ctx.globalAlpha = 0.5 * pb;
          for (var q = 0; q < petals; q++) {
            var pa = (q / petals) * 6.2832 + frame * 0.01;
            ctx.drawImage(spr2, p.x + Math.cos(pa) * pr - ps / 2, p.y + Math.sin(pa) * pr - ps / 2, ps, ps);
          }
        }
      }
      ctx.globalAlpha = 1;

      // 5b) Time — a slow chronal shimmer when the clock is being warped.
      if (timeI > 0.01) {
        var pulse = 0.5 + 0.5 * Math.sin(frame * 0.06);
        var tg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.2, W * 0.5, H * 0.5, Math.max(W, H) * 0.62);
        tg.addColorStop(0, "hsla(190, 90%, 65%, 0)");
        tg.addColorStop(1, "hsla(190, 90%, 65%, " + (0.06 * timeI * (0.6 + 0.4 * pulse)).toFixed(3) + ")");
        ctx.fillStyle = tg;
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 0.05 * timeI;
        ctx.fillStyle = "hsl(190, 90%, 70%)";
        var bandGap = 46, off = (frame * (0.4 + timeI)) % bandGap;
        for (var by = -bandGap + off; by < H; by += bandGap) ctx.fillRect(0, by, W, 1);
        ctx.globalAlpha = 1;
      }

      // 6) Event pulses — discovery shockwaves & little pings.
      for (var e = 0; e < events.length; e++) {
        var ev = events[e];
        var age = ev.age == null ? 0 : ev.age;       // seconds since fired
        var big = ev.type === "discovery";
        var greater = ev.tier === "greater";
        var dur = big ? (greater ? 1.9 : 1.4) : 0.6;
        if (age > dur) continue;
        var t = age / dur;
        var rad = (big ? (greater ? 340 : 240) : 60) * easeOut(t);
        var ex = ev.x == null ? W / 2 : ev.x;
        var ey = ev.y == null ? H / 2 : ev.y;
        var ehue = ev.hue == null ? 280 : ev.hue;
        ctx.globalAlpha = (1 - t) * (big ? 0.9 : 0.6);
        ctx.lineWidth = big ? (greater ? 4 : 3) : 1.5;
        ctx.strokeStyle = "hsla(" + ehue + ", 95%, 75%, 1)";
        ctx.beginPath();
        ctx.arc(ex, ey, rad, 0, 6.2832);
        ctx.stroke();
        if (greater) {
          ctx.globalAlpha = (1 - t) * 0.5;
          ctx.beginPath();
          ctx.arc(ex, ey, rad * 0.7, 0, 6.2832);
          ctx.stroke();
        }
        if (big) {
          var bloom = glowSprite(ehue);
          var bs = (greater ? 170 : 120) * (1 - t) + 40;
          ctx.globalAlpha = (1 - t) * 0.5;
          ctx.drawImage(bloom, ex - bs / 2, ey - bs / 2, bs, bs);
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
  };

  // --- tiny helpers --------------------------------------------------------
  function clamp01(v) { v = +v; return v < 0 ? 0 : v > 1 ? 1 : (v || 0); }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function bgRGB(life) {
    // Deep indigo void, warming a hair as it wakes. Matches CSS --bg0 feel.
    var r = Math.round(7 + 5 * life);
    var g = Math.round(7 + 3 * life);
    var b = Math.round(14 + 6 * life);
    return r + "," + g + "," + b;
  }

  window.LAWBOX = window.LAWBOX || {};
  window.LAWBOX.render = api;
})();
