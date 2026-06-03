(function () {
  "use strict";

  var root = window.LAWBOX || (window.LAWBOX = {});

  var defs = [
    {
      id: "gravity",
      name: "Gravity",
      glyph: "☋",
      color: "#7dd3fc",
      blurb: "Motes tumble toward wells and gather into heavy little knots.",
    },
    {
      id: "hunger",
      name: "Hunger",
      glyph: "✦",
      color: "#facc15",
      blurb: "Motes chase light crumbs like snacks with a magnetic smell.",
    },
    {
      id: "echo",
      name: "Echo",
      glyph: "◠",
      color: "#c084fc",
      blurb: "Every motion leaves a late ghost trying to catch up.",
    },
    {
      id: "orbit",
      name: "Orbit",
      glyph: "◯",
      color: "#34d399",
      blurb: "Nearest neighbors become tiny suns and unwilling moons.",
    },
    {
      id: "mischief",
      name: "Mischief",
      glyph: "⚡",
      color: "#fb7185",
      blurb: "A few motes refuse the rules and sparkle in the wrong direction.",
    },
    {
      id: "bloom",
      name: "Bloom",
      glyph: "❀",
      color: "#f0abfc",
      blurb: "Stable clusters blossom into petal bursts and floral trails.",
      unlockAt: 4,
    },
    {
      id: "memory",
      name: "Memory",
      glyph: "⟲",
      color: "#a7f3d0",
      blurb: "The swarm remembers old shapes and leaves faint fossils behind.",
      unlockAt: 9,
    },
    {
      id: "time",
      name: "Time",
      glyph: "⧗",
      color: "#fda4af",
      blurb: "The whole pocket cosmos slips between slow dream and bright panic.",
      unlockAt: 15,
    },
  ];

  var lawOrder = defs.map(function (law) {
    return law.id;
  });

  var lawById = defs.reduce(function (map, law) {
    map[law.id] = law;
    return map;
  }, {});

  var marquee = [
    {
      lawSet: ["gravity", "hunger"],
      name: "Snack Moons",
      lore: "Tiny appetites learn astronomy and orbit every bite.",
    },
    {
      lawSet: ["echo", "mischief"],
      name: "The Copycats",
      lore: "Every prank comes back wearing a bad disguise.",
    },
    {
      lawSet: ["orbit", "echo"],
      name: "Ghost Carousels",
      lore: "The old paths keep spinning after the riders vanish.",
    },
    {
      lawSet: ["gravity", "orbit"],
      name: "Doom Spirals",
      lore: "Everything falls, but at least it falls in circles.",
    },
    {
      lawSet: ["hunger", "mischief"],
      name: "Feral Sparks",
      lore: "The hungriest lights bite back and laugh about it.",
    },
    {
      lawSet: ["gravity", "bloom"],
      name: "Planet Flowers",
      lore: "Petals discover mass and decide to become worlds.",
    },
    {
      lawSet: ["memory", "echo"],
      name: "Ancestral Choir",
      lore: "The past harmonizes with its own afterimage.",
    },
    {
      lawSet: ["time", "mischief"],
      name: "Clock Riots",
      lore: "Seconds unionize, scatter, and refuse to stand in line.",
    },
    {
      lawSet: ["bloom", "hunger"],
      name: "Nectar Frenzy",
      lore: "Every blossom becomes a rumor about sweetness.",
    },
    {
      lawSet: ["time", "orbit"],
      name: "Hourglass Rings",
      lore: "The future loops around and pours through the present.",
    },
  ];

  var words = {
    gravity: {
      adjectives: ["heavy", "falling", "magnetic", "deep"],
      nouns: ["well", "planet", "anchor", "basement"],
      verbs: ["sinks", "bends", "pulls", "moors"],
    },
    hunger: {
      adjectives: ["bright", "famished", "sugared", "glowing"],
      nouns: ["snack", "crumb", "lantern", "appetite"],
      verbs: ["nibbles", "chases", "devours", "begs"],
    },
    echo: {
      adjectives: ["late", "ghostly", "repeating", "hollow"],
      nouns: ["afterimage", "chorus", "mirror", "memory"],
      verbs: ["answers", "copies", "returns", "haunts"],
    },
    orbit: {
      adjectives: ["round", "spiraling", "satellite", "dizzy"],
      nouns: ["carousel", "moon", "ring", "clock"],
      verbs: ["circles", "loops", "waltzes", "revolves"],
    },
    mischief: {
      adjectives: ["feral", "crooked", "giggling", "sparking"],
      nouns: ["prank", "rebel", "spark", "trick"],
      verbs: ["dodges", "heckles", "zigzags", "cheats"],
    },
    bloom: {
      adjectives: ["flowering", "petaled", "perfumed", "rooted"],
      nouns: ["garden", "orchard", "petal", "greenhouse"],
      verbs: ["blossoms", "roots", "unfurls", "pollinates"],
    },
    memory: {
      adjectives: ["remembered", "fossil", "ancestral", "half-forgotten"],
      nouns: ["archive", "fossil", "refrain", "keepsake"],
      verbs: ["recalls", "repeats", "preserves", "returns"],
    },
    time: {
      adjectives: ["hourglass", "frantic", "ancient", "paused"],
      nouns: ["second", "clock", "epoch", "deadline"],
      verbs: ["ticks", "stutters", "accelerates", "waits"],
    },
  };

  function normalizeIds(activeIds) {
    var seen = {};
    var ids = [];

    if (!Array.isArray(activeIds)) {
      return ids;
    }

    activeIds.forEach(function (item) {
      var id = typeof item === "string" ? item : item && item.id;
      if (lawById[id] && !seen[id]) {
        seen[id] = true;
        ids.push(id);
      }
    });

    return ids;
  }

  function canonicalIds(activeIds) {
    var ids = normalizeIds(activeIds);
    return lawOrder.filter(function (id) {
      return ids.indexOf(id) !== -1;
    });
  }

  function sameSet(left, right) {
    if (left.length !== right.length) {
      return false;
    }

    var sortedLeft = canonicalIds(left);
    var sortedRight = canonicalIds(right);

    return sortedLeft.every(function (id, index) {
      return id === sortedRight[index];
    });
  }

  function slugFor(ids) {
    return canonicalIds(ids).join("-");
  }

  function stableHash(text) {
    var hash = 2166136261;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return Math.abs(hash >>> 0);
  }

  function pick(list, seed, offset) {
    if (!list || !list.length) {
      return "";
    }
    return list[(seed + offset) % list.length];
  }

  function titleCase(text) {
    return text.replace(/\b[a-z]/g, function (letter) {
      return letter.toUpperCase();
    });
  }

  function marqueeFor(ids) {
    var normalized = normalizeIds(ids);
    for (var i = 0; i < marquee.length; i += 1) {
      if (sameSet(normalized, marquee[i].lawSet)) {
        return marquee[i];
      }
    }
    return null;
  }

  function nameStack(activeIds) {
    var ids = canonicalIds(activeIds);

    if (ids.length === 0) {
      return "Quiet Nothing";
    }

    var marqueeMatch = marqueeFor(ids);
    if (marqueeMatch) {
      return marqueeMatch.name;
    }

    var seed = stableHash(ids.join("|"));
    var first = words[ids[0]];
    var second = words[ids[1] || ids[0]];
    var third = words[ids[2] || ids[0]];

    var templates = [
      "The " + pick(first.adjectives, seed, 0) + " " + pick(second.nouns, seed, 1),
      pick(first.nouns, seed, 2) + " That " + pick(second.verbs, seed, 3),
      "The " + pick(first.adjectives, seed, 4) + " " + pick(second.nouns, seed, 5) + " of " + pick(third.nouns, seed, 6),
      pick(first.verbs, seed, 7) + " with " + pick(second.adjectives, seed, 8) + " " + pick(third.nouns, seed, 9),
    ];

    return titleCase(templates[seed % templates.length]);
  }

  function phenomenonFor(activeIds) {
    var ids = canonicalIds(activeIds);
    if (ids.length < 2) {
      return null;
    }

    var marqueeMatch = marqueeFor(ids);
    if (marqueeMatch) {
      return {
        id: "marquee-" + slugFor(marqueeMatch.lawSet),
        name: marqueeMatch.name,
        isMarquee: true,
        lore: marqueeMatch.lore,
        tags: canonicalIds(marqueeMatch.lawSet),
      };
    }

    return {
      id: "stack-" + slugFor(ids),
      name: nameStack(ids),
      isMarquee: false,
      lore: "",
      tags: ids.slice(),
    };
  }

  root.laws = {
    defs: defs.slice(),
    marquee: marquee.map(function (combo) {
      return {
        lawSet: combo.lawSet.slice(),
        name: combo.name,
        lore: combo.lore,
      };
    }),
    phenomenonFor: phenomenonFor,
    nameStack: nameStack,
  };
})();
