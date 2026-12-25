// v2.3 personality-by-config tests
const test = require("node:test");
const assert = require("node:assert/strict");
const BehaviorController = require("../behavior-controller.js");
const Chars = require("../characters-config.js");

const DT = 0.25;
// Simulate autonomous behaviour; renderer-side locomotion changes are mirrored (walk/sit/stand_up).
function simulate(charId, seconds, seed, quiet = false) {
  const bc = new BehaviorController({ seed });
  if (quiet) bc.setQuietMode(true);
  const counts = {};
  const times = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    bc.update(DT, { charId, activityFreq: "medium", quietMode: quiet, userActive: false, perched: false, onAction: (a) => {
      if (a === "sit_rest") bc.setLocomotion("sit", { sitSource: "autonomous" });
      if (a === "stand_up" && bc.locomotion === "sit") bc.setLocomotion("idle");
      if (a === "walk") bc.setLocomotion("walk");
      if (a !== "stand_up") { counts[a] = (counts[a] || 0) + 1; times.push(bc.clock); }
    } });
    if (bc.locomotion === "walk" && bc.behavior !== "walk") bc.setLocomotion("idle");
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { counts, total, times, perMin: total / (seconds / 60) };
}
function aggregate(charId, seconds, seeds, quiet = false) {
  const counts = {}; let total = 0; let maxPerMin = 0;
  for (const s of seeds) {
    const r = simulate(charId, seconds, s, quiet);
    for (const [k, v] of Object.entries(r.counts)) counts[k] = (counts[k] || 0) + v;
    total += r.total;
    maxPerMin = Math.max(maxPerMin, r.perMin);
  }
  const share = {};
  for (const [k, v] of Object.entries(counts)) share[k] = v / total;
  return { counts, total, share, maxPerMin };
}
const SEEDS = Array.from({ length: 30 }, (_, i) => 1000 + i * 7);

test("each character's config loads with all personality fields", () => {
  for (const id of ["ziye", "baijing"]) {
    const c = Chars.getCharacterConfig(id);
    assert.ok(Chars.CHARACTERS[id], id + " registered");
    for (const f of ["weights", "durations", "cooldowns", "gaze", "motion", "feedback", "baseInterval", "perchPreference"]) assert.ok(c[f] !== undefined, id + " missing " + f);
    for (const f of ["speed", "hold", "mouseHold"]) assert.ok(c.gaze[f] !== undefined, id + " gaze." + f);
    const bc = new BehaviorController({ seed: 1 });
    assert.equal(bc.getPersonality(id), c);
  }
  assert.equal(Chars.getCharacterConfig("does_not_exist"), Chars.getCharacterConfig("ziye"), "unknown id falls back to defaults");
});

test("personality traits are configured in the expected direction", () => {
  const z = Chars.getCharacterConfig("ziye"), b = Chars.getCharacterConfig("baijing");
  assert.ok(z.weights.walk < b.weights.walk, "紫夜 walks less");
  assert.ok(z.weights.zone_out > b.weights.zone_out && z.weights.sit_rest > b.weights.sit_rest, "紫夜 zones out / sits more");
  assert.ok(z.gaze.speed < b.gaze.speed, "紫夜 slower gaze");
  assert.ok(z.gaze.hold[0] > b.gaze.hold[0], "紫夜 longer gaze holds");
  assert.ok(z.feedback.shy > b.feedback.shy, "紫夜 more visible shy");
  assert.ok(z.perchPreference > b.perchPreference, "紫夜 prefers window-edge rest");
  assert.ok(z.feedback.happy < b.feedback.happy, "紫夜 restrained happy feedback");
  assert.ok(b.gaze.mouseHold > z.gaze.mouseHold && b.gaze.mouseGain > z.gaze.mouseGain, "白鲸 pays more attention to mouse");
  assert.ok(b.weights.look_edge > z.weights.look_edge, "白鲸 curious glances");
  assert.ok(b.motion.head > z.motion.head && b.motion.eye > z.motion.eye, "白鲸 livelier head/eye motion");
});

test("seeded long sims: 白鲸 walk share > 紫夜; 紫夜 zone-out + sit share > 白鲸", () => {
  const z = aggregate("ziye", 3600, SEEDS);
  const b = aggregate("baijing", 3600, SEEDS);
  const zQuietShare = (z.share.zone_out || 0) + (z.share.sit_rest || 0);
  const bQuietShare = (b.share.zone_out || 0) + (b.share.sit_rest || 0);
  console.log("distribution ziye:", JSON.stringify(z.share), "baijing:", JSON.stringify(b.share));
  assert.ok((b.share.walk || 0) > (z.share.walk || 0) * 1.8, `walk share baijing ${b.share.walk} vs ziye ${z.share.walk}`);
  assert.ok(zQuietShare > bQuietShare * 1.3, `zone+sit share ziye ${zQuietShare} vs baijing ${bQuietShare}`);
});

test("neither character exceeds a sane activity ceiling", () => {
  for (const id of ["ziye", "baijing"]) {
    const r = aggregate(id, 3600, SEEDS);
    assert.ok(r.maxPerMin <= 4.0, `${id} max ${r.maxPerMin.toFixed(2)} actions/min`);
    // no two autonomous actions start within 8 s of each other
    for (const s of SEEDS.slice(0, 10)) {
      const t = simulate(id, 3600, s).times;
      for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 8, `${id} actions ${t[i - 1]} and ${t[i]} too close`);
    }
  }
});

test("quiet mode overrides personality for both characters", () => {
  for (const id of ["ziye", "baijing"]) {
    const r = aggregate(id, 1800, SEEDS.slice(0, 10), true);
    for (const n of ["walk", "sit_rest", "look_edge", "head_tilt", "short_doze"]) assert.ok(!r.counts[n], `${id} quiet produced ${n}`);
  }
});

test("a dummy third character works from config alone", () => {
  const cfg = Chars.registerCharacter("dummy_third", {
    label: "测试角色",
    weights: { walk: 6.0, zone_out: 0.5, sit_rest: 0.3 },
    baseInterval: [12, 20],
    cooldowns: { walk: 30 },
    gaze: { speed: 1.1 },
  });
  assert.equal(cfg.gaze.speed, 1.1);
  assert.deepEqual(cfg.gaze.hold, Chars.DEFAULTS.gaze.hold, "unspecified fields inherit defaults");
  assert.ok(cfg.feedback.happy === 1.0 && cfg.motion.head === 1.0);
  const bc = new BehaviorController({ seed: 4 });
  assert.equal(bc.getPersonality("dummy_third").label, "测试角色");
  const d = aggregate("dummy_third", 3600, SEEDS.slice(0, 10));
  const b = aggregate("baijing", 3600, SEEDS.slice(0, 10));
  assert.ok(d.total > 0);
  assert.ok((d.share.walk || 0) > (b.share.walk || 0), "dummy config with high walk weight walks more");
  const q = aggregate("dummy_third", 1800, SEEDS.slice(0, 5), true);
  assert.ok(!q.counts.walk, "quiet mode overrides dummy personality too");
  delete Chars.CHARACTERS.dummy_third;
});

test("no per-character branching in behavior-controller.js", () => {
  const fs = require("node:fs");
  const src = fs.readFileSync(require("node:path").join(__dirname, "..", "behavior-controller.js"), "utf8");
  assert.doesNotMatch(src, /["']baijing["']/);
  assert.doesNotMatch(src, /===\s*["']ziye["']/);
});
