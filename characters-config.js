// Per-character personality config (v2.3 Section 三).
// One place for personality. behavior-controller.js and rig-engine.js read this config;
// there is no per-character logic. To add a third character, add an entry here (plus its art assets).
//
// Fields:
//   weights            autonomous behavior weights (relative)
//   baseInterval       [min, max] seconds between autonomous decisions
//   durations          { behavior: [base, randomExtra] } seconds
//   cooldowns          { behavior: seconds } (walk is also scaled by the activity-frequency setting)
//   gaze.speed         gaze movement speed multiplier (1 = v2.2.3 default)
//   gaze.hold          [min, max] seconds a wandering gaze stays fixed
//   gaze.centerChance  chance a wander returns to looking straight ahead
//   gaze.range         amplitude of wandering glances (1 = default)
//   gaze.mouseHold     seconds she keeps looking where the mouse was after it stops
//   gaze.mouseGain     how strongly the eyes/head follow the mouse (1 = default)
//   motion.head / motion.eye   head / eye motion amplitude multipliers
//   motion.tilt        head-tilt amplitude multiplier
//   motion.sway        idle weight-shift amplitude multiplier
//   feedback.happy / shy / pet / poke   interaction feedback intensity multipliers
//   perchPreference    multiplier on how readily she goes to rest on a window edge (>1 = prefers)
(() => {
  const DEFAULTS = {
    label: "",
    weights: { zone_out: 2.4, look_edge: 2.0, head_tilt: 2.0, double_blink: 1.4, sit_rest: 1.8, walk: 1.6, short_doze: 1.3 },
    baseInterval: [14, 27],
    durations: {
      zone_out: [4.5, 4.0], look_edge: [2.8, 2.4], head_tilt: [2.8, 2.2], double_blink: [1.0, 0],
      short_doze: [4.2, 3.0], sit_rest: [7.5, 6.0], walk: [3.0, 3.8],
    },
    cooldowns: { zone_out: 34, look_edge: 28, head_tilt: 38, double_blink: 45, short_doze: 65, sit_rest: 65, walk: 45 },
    gaze: { speed: 1.0, hold: [3.8, 8.0], centerChance: 0.5, range: 1.0, mouseHold: 2.6, mouseGain: 1.0 },
    motion: { head: 1.0, eye: 1.0, tilt: 1.0, sway: 1.0 },
    feedback: { happy: 1.0, shy: 1.0, pet: 1.0, poke: 1.0 },
    perchPreference: 1.0,
    happyScale: 1.0,
  };

  const CHARACTERS = {
    // 紫夜：安静、慵懒、略带神秘感
    ziye: {
      label: "紫夜",
      weights: { zone_out: 3.8, look_edge: 1.8, head_tilt: 1.9, double_blink: 1.3, sit_rest: 3.0, walk: 0.6, short_doze: 1.8 },
      baseInterval: [18, 32],
      durations: {
        zone_out: [5.5, 4.5], look_edge: [3.2, 2.4], head_tilt: [3.2, 2.2], double_blink: [1.0, 0],
        short_doze: [5.0, 3.0], sit_rest: [9.0, 6.0], walk: [2.8, 3.0],
      },
      cooldowns: { zone_out: 30, look_edge: 32, head_tilt: 36, double_blink: 45, short_doze: 60, sit_rest: 55, walk: 70 },
      gaze: { speed: 0.72, hold: [5.0, 9.5], centerChance: 0.6, range: 0.8, mouseHold: 2.2, mouseGain: 0.9 },
      motion: { head: 0.85, eye: 0.9, tilt: 1.1, sway: 0.8 },
      feedback: { happy: 0.8, shy: 1.25, pet: 1.15, poke: 0.85 },
      perchPreference: 1.6,
      happyScale: 0.88,
    },
    // 白鲸：温柔、活泼、好奇心更强（但不会一直动个不停）
    baijing: {
      label: "白鲸",
      weights: { zone_out: 1.7, look_edge: 2.8, head_tilt: 2.3, double_blink: 1.6, sit_rest: 1.3, walk: 2.6, short_doze: 0.9 },
      baseInterval: [13, 25],
      durations: {
        zone_out: [4.0, 3.5], look_edge: [2.6, 2.2], head_tilt: [2.5, 2.0], double_blink: [1.0, 0],
        short_doze: [4.0, 2.5], sit_rest: [7.0, 5.0], walk: [3.2, 3.8],
      },
      cooldowns: { zone_out: 38, look_edge: 24, head_tilt: 34, double_blink: 42, short_doze: 70, sit_rest: 70, walk: 40 },
      gaze: { speed: 1.25, hold: [3.2, 6.6], centerChance: 0.35, range: 1.15, mouseHold: 3.6, mouseGain: 1.1 },
      motion: { head: 1.15, eye: 1.12, tilt: 1.05, sway: 1.15 },
      feedback: { happy: 1.25, shy: 0.95, pet: 1.05, poke: 1.1 },
      perchPreference: 0.9,
      happyScale: 1.12,
    },
  };

  function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function merge(base, over) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!isObj(over)) return out;
    for (const k of Object.keys(over)) {
      out[k] = isObj(base[k]) && isObj(over[k]) ? merge(base[k], over[k]) : (Array.isArray(over[k]) ? over[k].slice() : over[k]);
    }
    return out;
  }

  const cache = {};
  function getCharacterConfig(id) {
    const key = CHARACTERS[id] ? id : "ziye";
    if (!cache[key]) cache[key] = merge(DEFAULTS, CHARACTERS[key]);
    return cache[key];
  }
  // Register or override a character purely from config (used for tests / future characters)
  function registerCharacter(id, cfg) {
    CHARACTERS[id] = cfg || {};
    delete cache[id];
    return getCharacterConfig(id);
  }

  const api = { DEFAULTS, CHARACTERS, getCharacterConfig, registerCharacter, listCharacters: () => Object.keys(CHARACTERS) };
  const root = typeof window !== "undefined" ? window : globalThis;
  root.PetCharacters = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
