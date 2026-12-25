// Sleep downclock, wake dt handling and long-run stability (v2.2.3)
const test = require("node:test");
const assert = require("node:assert/strict");
const BehaviorController = require("../behavior-controller.js");
const RT = require("../runtime-guards.js");

test("sleep downclock: deep sleep stops behavior decisions and lowers physics/draw rates", () => {
  const sleep = RT.ratesForState({ deepSleep: true, isActive: false });
  const idle = RT.ratesForState({ deepSleep: false, isActive: false });
  const active = RT.ratesForState({ deepSleep: false, isActive: true });
  assert.equal(sleep.behaviorMs, Infinity);
  assert.equal(sleep.useSleepTimer, true);
  assert.ok(sleep.rigMs > idle.rigMs && idle.rigMs > active.rigMs);
  assert.ok(sleep.frameMs > idle.frameMs && idle.frameMs > active.frameMs);
  assert.ok(1000 / sleep.frameMs <= 11, "deep sleep draw <= ~10 fps");

  const bc = new BehaviorController({ seed: 3 });
  bc.setLocomotion("sleep");
  const acts = [];
  for (let i = 0; i < 6000; i++) bc.update(0.1, { onAction: (a) => acts.push(a) });
  assert.equal(acts.length, 0, "no autonomous behavior while asleep");
  assert.equal(bc.behavior, "sleep");
});

test("wake dt handling: long gaps are clamped, negative/invalid gaps become 0, normal frames pass through", () => {
  assert.equal(RT.computeFrameDt(1000, 984), 0.016);
  assert.equal(RT.computeFrameDt(10000, 1000), 0.1, "wake after long sleep tick gap clamped to 0.1s");
  assert.equal(RT.computeFrameDt(500, 1000), 0);
  assert.equal(RT.computeFrameDt(NaN, 0), 0);
  // After wake, a clamped dt cannot skip an overlay straight from enter to finished
  const bc = new BehaviorController({ seed: 3 });
  bc.setLocomotion("sleep");
  bc.setLocomotion("idle");
  bc.triggerOverlay("wake", 0.18, 1.0, 0.35, true);
  bc.update(RT.computeFrameDt(60000, 0), { userActive: true });
  const w = bc.getOverlayWeights().wake;
  assert.ok(w > 0 && w < 1, "wake overlay still entering after clamped step: " + w);
});

test("long-run stability (simulated 6 h with interactions, quiet toggles, sleep cycles, switches)", () => {
  const bc = new BehaviorController({ seed: 2026, debug: true });
  const dt = 0.25;
  const total = Math.round((6 * 3600) / dt);
  let quiet = false;
  let maxLog = 0, maxDecisionLog = 0;
  let bad = 0;
  const counts = {};
  for (let i = 0; i < total; i++) {
    const sec = i * dt;
    if (i % Math.round(600 / dt) === 0 && i > 0) { quiet = !quiet; bc.setQuietMode(quiet); }
    if (i % Math.round(97 / dt) === 0 && i > 0) bc.noteUserInteraction(() => {});
    if (i % Math.round(400 / dt) === 0 && i > 0) bc.triggerOverlay(["happy", "petting", "pout", "dance"][(i / 1600) % 4 | 0], 0.2, 1.2, 0.35);
    const cycle = sec % 900;
    if (cycle < dt && sec > 0) bc.setLocomotion("sleep");
    if (cycle >= 120 && cycle < 120 + dt) bc.setLocomotion("idle");
    if (i % Math.round(1500 / dt) === 0 && i > 0) bc.resetForCharacterSwitch(i % 2 ? "ziye" : "baijing", false);
    bc.update(dt, { charId: i % 2 ? "ziye" : "baijing", quietMode: quiet, userActive: false, perched: false,
      onAction: (a) => {
        counts[a] = (counts[a] || 0) + 1;
        if (a === "sit_rest") bc.setLocomotion("sit", { sitSource: "autonomous" });
        if (a === "stand_up" && bc.locomotion === "sit") bc.setLocomotion("idle");
        if (a === "walk") { bc.setLocomotion("walk"); }
      } });
    if (bc.locomotion === "walk" && bc.behavior !== "walk") bc.setLocomotion("idle");
    for (const v of Object.values(bc.getOverlayWeights())) if (!(v >= 0 && v <= 1)) bad++;
    if (!Number.isFinite(bc.clock) || !Number.isFinite(bc.nextDecisionAt)) bad++;
    if (bc.locomotion === "sit" && bc.sitSource === "autonomous" && bc.behavior !== "sit_rest" && bc.behaviorRemaining === 0) {
      // autonomous sit must not get stuck after its behavior ended
    }
    maxLog = Math.max(maxLog, bc.log.length);
    maxDecisionLog = Math.max(maxDecisionLog, bc.decisionLog.length);
  }
  assert.equal(bad, 0);
  assert.ok(maxLog <= 120, "behavior log capped: " + maxLog);
  assert.ok(maxDecisionLog <= 60, "decision log capped: " + maxDecisionLog);
  assert.ok(bc.overlayState.pending === null || bc.overlayState.pending.name !== undefined);
  console.log("long-run action counts:", JSON.stringify(counts));
});

test("long-run: autonomous ground sit never remains stuck after behavior ends", () => {
  const bc = new BehaviorController({ seed: 77 });
  let stuck = 0;
  for (let i = 0; i < 4 * 3600 * 4; i++) {
    bc.update(0.25, { charId: "ziye", userActive: false, perched: false, onAction: (a) => {
      if (a === "sit_rest") bc.setLocomotion("sit", { sitSource: "autonomous" });
      if (a === "stand_up" && bc.locomotion === "sit") bc.setLocomotion("idle");
    } });
    if (i % 700 === 0) bc.noteUserInteraction((a) => { if (a === "stand_up" && bc.locomotion === "sit") bc.setLocomotion("idle"); });
    if (bc.locomotion === "sit" && bc.sitSource === "autonomous" && bc.behavior !== "sit_rest") stuck++;
  }
  assert.equal(stuck, 0);
});
