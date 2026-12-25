// BehaviorController regression tests (v2.2.3)
const test = require("node:test");
const assert = require("node:assert/strict");
const BehaviorController = require("../behavior-controller.js");

const DT = 0.1;
function run(bc, seconds, ctx = {}, onAction) {
  const actions = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    bc.update(DT, Object.assign({ charId: "baijing", activityFreq: "medium", quietMode: false, userActive: false, perched: false,
      onAction: (a, m) => { actions.push({ t: +bc.clock.toFixed(1), a, m }); if (onAction) onAction(a, m, bc); } }, ctx));
  }
  return actions;
}
function seeded(seed, debug = false) { return new BehaviorController({ seed, debug }); }

test("weights: personality weights bias selection (白鲸 walks more than 紫夜)", () => {
  const count = (charId) => {
    let walk = 0, total = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const bc = seeded(seed);
      const acts = run(bc, 1200, { charId });
      for (const x of acts) { if (x.a === "walk") walk++; if (x.a !== "stand_up") total++; }
    }
    return walk / total;
  };
  const z = count("ziye"), b = count("baijing");
  assert.ok(b > z * 1.5, `baijing walk share ${b} should exceed ziye ${z}`);
});

test("weights: ramp scales walk/sit weights down right after quiet mode is turned off", () => {
  const bc = seeded(7, true);
  bc.setQuietMode(true);
  run(bc, 5, { quietMode: true });
  bc.setQuietMode(false);
  assert.ok(bc.getQuietRamp() < 0.2);
  run(bc, 20, { quietMode: false });
  const dec = bc.decisionLog.filter((d) => d.kind === "decision" && d.candidates);
  assert.ok(dec.length > 0);
  const w = dec[0].candidates.find((c) => c.name === "walk");
  if (w.eligible) assert.ok(w.weight < w.baseWeight, "walk weight reduced during ramp");
  run(bc, 60, { quietMode: false });
  assert.equal(bc.getQuietRamp(), 1);
});

test("cooldowns: a chosen behavior is not re-picked while cooling down; no immediate repeats", () => {
  for (const charId of ["ziye", "baijing"]) {
    const bc = seeded(11, true);
    const acts = run(bc, 900, { charId }).filter((x) => x.a !== "stand_up");
    for (let i = 1; i < acts.length; i++) assert.notEqual(acts[i].a, acts[i - 1].a, "consecutive repeat");
    const last = {};
    for (const x of acts) {
      if (last[x.a] !== undefined) {
        const gap = x.t - last[x.a];
        const cfgCd = require("../characters-config.js").getCharacterConfig(charId).cooldowns; const minCd = x.a === "walk" ? cfgCd.walk * 0.6 : cfgCd[x.a];
        assert.ok(gap >= minCd - 0.2, `${x.a} repeated after ${gap}s < cooldown ${minCd}`);
      }
      last[x.a] = x.t;
    }
    const cdEntries = bc.decisionLog.flatMap((d) => d.candidates || []).filter((c) => c.reason === "cooldown");
    assert.ok(cdEntries.length > 0, "decision log records cooldown reasons");
  }
});

test("interaction interrupts autonomous behavior: autonomous sit stands up, walk continues, perch rest pauses & resumes", () => {
  // autonomous sit
  const bc = seeded(3);
  bc.behavior = "sit_rest"; bc.behaviorRemaining = 9; bc.behaviorTotal = 9;
  bc.setLocomotion("sit", { sitSource: "autonomous" });
  const acts = [];
  bc.noteUserInteraction((a) => acts.push(a));
  assert.deepEqual(acts, ["stand_up"]);
  assert.equal(bc.behavior, "calm");
  assert.equal(bc.sitSource, "none");

  // walking: click overlay composes, walk not cancelled
  const w = seeded(3);
  w.behavior = "walk"; w.behaviorRemaining = 3;
  w.setLocomotion("walk");
  w.noteUserInteraction(() => {});
  assert.equal(w.locomotion, "walk");
  assert.equal(w.behavior, "walk");

  // perched rest with resumable behavior
  const p = seeded(3);
  p.setLocomotion("sit", { sitSource: "perch" });
  p.behavior = "zone_out"; p.behaviorRemaining = 5; p.behaviorTotal = 6;
  p.noteUserInteraction(() => {});
  assert.equal(p.behavior, "calm");
  assert.ok(p.pausedBehavior && p.pausedBehavior.name === "zone_out");
  p.triggerOverlay("petting", 0.2, 0.6, 0.3);
  for (let i = 0; i < 60; i++) p.update(DT, { charId: "ziye", perched: true, userActive: false });
  assert.equal(p.behavior, "zone_out", "perched rest resumes after interaction overlay ends");
  assert.equal(p.locomotion, "sit");
});

test("interaction grace: no autonomous decision right after user interaction", () => {
  const bc = seeded(5);
  run(bc, 60);
  bc.noteUserInteraction(() => {});
  const acts = run(bc, 13.5);
  assert.equal(acts.filter((x) => x.a !== "stand_up").length, 0);
});

test("quiet mode: no walk, sit, look_edge, head_tilt, short_doze; keeps double_blink/zone_out; blocks proactive", () => {
  const names = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const bc = seeded(seed);
    bc.setQuietMode(true);
    for (const x of run(bc, 1500, { quietMode: true })) names.add(x.a);
    assert.equal(bc.allowsProactive("perch_climb"), false);
    assert.equal(bc.allowsProactive("random_talk"), false);
    assert.equal(bc.allowsProactive("startup_greeting"), false);
  }
  for (const n of ["walk", "sit_rest", "look_edge", "head_tilt", "short_doze", "stand_up"]) assert.ok(!names.has(n), "quiet mode produced " + n);
  assert.ok(names.has("double_blink") || names.has("zone_out"), "subtle idle life kept");
  const n = seeded(1);
  assert.equal(n.allowsProactive("perch_climb"), true);
});

test("quiet mode: turning on while walking/sitting lets the current action finish naturally", () => {
  const bc = seeded(2);
  bc.behavior = "walk"; bc.behaviorRemaining = 4;
  bc.setLocomotion("walk");
  const r = bc.setQuietMode(true);
  assert.equal(r.finishing, true);
  assert.equal(bc.locomotion, "walk", "walk not cut");
  assert.equal(bc.behavior, "walk");
  run(bc, 2, { quietMode: true });
  assert.equal(bc.locomotion, "walk");
  // renderer ends the walk
  bc.setLocomotion("idle");
  run(bc, 0.5, { quietMode: true });
  assert.equal(bc.locomotion, "idle");
  run(bc, 4, { quietMode: true }); // walk behavior timer finishes
  assert.equal(bc.quietFinishing, false);
  assert.equal(bc.getQuietState().phase, "quiet");

  const s = seeded(2);
  s.behavior = "sit_rest"; s.behaviorRemaining = 5;
  s.setLocomotion("sit", { sitSource: "autonomous" });
  s.setQuietMode(true);
  const acts = [];
  for (let i = 0; i < 30; i++) s.update(DT, { quietMode: true, onAction: (a) => acts.push(a) });
  assert.equal(s.locomotion, "sit", "sit continues");
  assert.equal(acts.length, 0);
  for (let i = 0; i < 30; i++) s.update(DT, { quietMode: true, onAction: (a, m) => { acts.push(a); if (a === "stand_up") s.setLocomotion("idle"); } });
  assert.deepEqual(acts, ["stand_up"], "sit ends naturally by standing up");
  assert.equal(s.getQuietState().phase, "quiet");
});

test("quiet mode: turning off ramps autonomous behavior back gradually", () => {
  const bc = seeded(9);
  bc.setQuietMode(true);
  run(bc, 30, { quietMode: true });
  bc.setQuietMode(false);
  assert.equal(bc.getQuietState().phase, "ramping");
  const early = run(bc, 5, { quietMode: false }).filter((x) => x.a !== "stand_up");
  assert.equal(early.length, 0, "no immediate burst after turning quiet off");
  const r1 = bc.getQuietRamp();
  run(bc, 25, { quietMode: false });
  const r2 = bc.getQuietRamp();
  assert.ok(r2 > r1 && r2 < 1);
  run(bc, 40, { quietMode: false });
  assert.equal(bc.getQuietState().phase, "normal");
  const later = run(bc, 300, { quietMode: false }).filter((x) => x.a !== "stand_up");
  assert.ok(later.length > 3, "autonomous behavior returns");
});

test("sit-end recovery: autonomous sit stands up when its timer ends; perch sit does not", () => {
  const bc = seeded(4);
  bc.behavior = "sit_rest"; bc.behaviorRemaining = 2;
  bc.setLocomotion("sit", { sitSource: "autonomous" });
  const acts = [];
  for (let i = 0; i < 30; i++) bc.update(DT, { onAction: (a, m) => { acts.push([a, m.reason]); if (a === "stand_up") bc.setLocomotion("idle"); } });
  assert.deepEqual(acts, [["stand_up", "timer_end"]]);
  assert.equal(bc.locomotion, "idle");
  assert.equal(bc.behavior, "calm");

  const p = seeded(4);
  p.behavior = "sit_rest"; p.behaviorRemaining = 2;
  p.setLocomotion("sit", { sitSource: "perch" });
  const pa = [];
  for (let i = 0; i < 30; i++) p.update(DT, { perched: true, onAction: (a) => pa.push(a) });
  assert.ok(!pa.includes("stand_up"));
  assert.equal(p.locomotion, "sit");
});

test("seed reproducibility: same seed + same inputs => same behavior sequence; different seed differs", () => {
  const seq = (seed, charId) => {
    const bc = seeded(seed);
    const out = [];
    for (let i = 0; i < 9000; i++) {
      // scripted inputs: interaction every ~90 s
      if (i === 900 || i === 2700 || i === 5000) bc.noteUserInteraction(() => {});
      bc.update(DT, { charId, onAction: (a) => out.push(bc.clock.toFixed(1) + ":" + a + ":" + JSON.stringify(bc.behaviorMeta)) });
    }
    return out.join("|");
  };
  for (const c of ["ziye", "baijing"]) {
    const a = seq(1234, c), b = seq(1234, c), d = seq("other", c);
    assert.ok(a.length > 50);
    assert.equal(a, b);
    assert.notEqual(a, d);
  }
  const r1 = BehaviorController.createRandom(99), r2 = BehaviorController.createRandom(99);
  for (let i = 0; i < 100; i++) { const v = r1(); assert.equal(v, r2()); assert.ok(v >= 0 && v < 1); }
  assert.equal(BehaviorController.createRandom(null), Math.random);
});

test("decision log: only in debug mode; records candidates, weights, cooldowns, pick and reasons", () => {
  const normal = seeded(21);
  run(normal, 600);
  assert.equal(normal.decisionLog.length, 0);
  assert.equal(normal.lastDecision, null);

  const dbg = seeded(21, true);
  run(dbg, 600);
  assert.ok(dbg.decisionLog.length > 3 && dbg.decisionLog.length <= 60);
  const d = dbg.decisionLog.find((x) => x.kind === "decision" && x.picked);
  assert.ok(d.candidates.length >= 5);
  for (const c of d.candidates) {
    assert.equal(typeof c.weight, "number");
    assert.equal(typeof c.cooldownLeft, "number");
    assert.ok(c.reason, "every candidate has a reason");
  }
  assert.equal(d.candidates.filter((c) => c.reason === "picked").length, 1);
  assert.equal(typeof d.roll, "number");
  // debug logging does not change the random sequence
  const a = seeded(21), b = seeded(21, true);
  const sa = run(a, 600).map((x) => x.t + x.a).join(), sb = run(b, 600).map((x) => x.t + x.a).join();
  assert.equal(sa, sb);
});

test("module loads in Node and exposes rules", () => {
  assert.equal(typeof BehaviorController, "function");
  assert.ok(BehaviorController.ACTION_RULES.drag.priority > BehaviorController.ACTION_RULES.petting.priority);
  assert.ok(BehaviorController.QUIET_RULES.blockedBehaviors.includes("walk"));
});

test("quiet mode: finishing flag clears even if she falls asleep right after the walk ends", () => {
  const bc = seeded(2);
  bc.setLocomotion("walk", {});
  bc.setQuietMode(true);
  assert.equal(bc.quietFinishing, true);
  bc.setLocomotion("sleep");
  run(bc, 1, { quietMode: true });
  assert.equal(bc.quietFinishing, false);
});
