(function () {
  "use strict";

  var root = window.LAWBOX || (window.LAWBOX = {});
  var AudioContextType = window.AudioContext || window.webkitAudioContext;
  var ctx = null;
  var master = null;
  var layers = {};
  var activeIds = {};
  var gestureStarted = false;

  var tones = {
    gravity: { frequency: 94, type: "sine", gain: 0.035 },
    hunger: { frequency: 188, type: "triangle", gain: 0.03 },
    echo: { frequency: 282, type: "sine", gain: 0.025 },
    orbit: { frequency: 141, type: "sawtooth", gain: 0.018 },
    mischief: { frequency: 377, type: "square", gain: 0.014 },
    bloom: { frequency: 235, type: "triangle", gain: 0.022 },
    memory: { frequency: 128, type: "sine", gain: 0.019 },
    time: { frequency: 311, type: "sawtooth", gain: 0.013 },
  };

  function now() {
    return ctx ? ctx.currentTime : 0;
  }

  function init() {
    gestureStarted = true;

    if (ctx) {
      if (ctx.state === "suspended" && ctx.resume) {
        ctx.resume();
      }
      return true;
    }

    if (!AudioContextType) {
      return false;
    }

    try {
      ctx = new AudioContextType();
      master = ctx.createGain();
      master.gain.value = 0.18;
      master.connect(ctx.destination);
      return true;
    } catch (error) {
      ctx = null;
      master = null;
      return false;
    }
  }

  function createLayer(id) {
    if (!init() || layers[id]) {
      return layers[id] || null;
    }

    var tone = tones[id] || { frequency: 220, type: "sine", gain: 0.02 };
    var oscillator = ctx.createOscillator();
    var gain = ctx.createGain();
    var filter = ctx.createBiquadFilter();

    oscillator.type = tone.type;
    oscillator.frequency.value = tone.frequency;
    filter.type = "lowpass";
    filter.frequency.value = 900;
    gain.gain.value = 0;

    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    oscillator.start();

    layers[id] = {
      oscillator: oscillator,
      gain: gain,
      filter: filter,
      targetGain: tone.gain,
    };

    return layers[id];
  }

  function setActive(active) {
    if (!gestureStarted || !init()) {
      return;
    }

    var next = {};
    if (Array.isArray(active)) {
      active.forEach(function (law) {
        var id = typeof law === "string" ? law : law && law.id;
        var intensity = typeof law === "string" ? 1 : Number(law && law.intensity);
        if (tones[id]) {
          next[id] = isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 1;
        }
      });
    }

    Object.keys(tones).forEach(function (id) {
      var layer = createLayer(id);
      if (!layer) {
        return;
      }

      var target = next[id] ? layer.targetGain * next[id] : 0.0001;
      try {
        layer.gain.gain.cancelScheduledValues(now());
        layer.gain.gain.setTargetAtTime(target, now(), 0.08);
        layer.filter.frequency.setTargetAtTime(500 + (next[id] || 0) * 1600, now(), 0.12);
      } catch (error) {
        layer.gain.gain.value = target;
      }
    });

    activeIds = next;
  }

  function event(evt) {
    if (!gestureStarted || !init() || !evt) {
      return;
    }

    var start = now();
    var oscillator = ctx.createOscillator();
    var gain = ctx.createGain();
    var activeCount = Object.keys(activeIds).length;
    var base = evt.type === "phenomenon" ? 520 : 320;

    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(base + activeCount * 70, start);
    oscillator.frequency.exponentialRampToValueAtTime(base * 1.65 + activeCount * 40, start + 0.18);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);

    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(start);
    oscillator.stop(start + 0.42);
  }

  root.audio = {
    init: init,
    setActive: setActive,
    event: event,
  };
})();
