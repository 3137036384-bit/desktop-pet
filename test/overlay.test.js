// Overlay priority / crossfade / interrupt / feedback side-effect tests (v2.2.3)
const test = require("node:test");
const assert = require("node:assert/strict");
const BehaviorController = require("../behavior-controller.js");
const RT = require("../runtime-guards.js");

const F = 1 / 60;
function step(bc, n, loco) { for (let i = 0; i < n; i++) bc.update(F, { charId: "ziye", userActive: true, perched: false }); }
function weightsSum(bc) { return Object.values(bc.getOverlayWeights()).reduce((a, b) => a + b, 0); }

test("priority: lower-priority request during dance is rejected; drag overrides everything", () => {
  const bc = new BehaviorController();
  bc.triggerOverlay("dance", 0.2, 3.0, 0.4);
  step(bc, 20);
  const r = bc.triggerOverlay("happy", 0.2, 1.2, 0.35);
  assert.equal(r.status, "rejected");
  assert.equal(r.accepted, false);
  assert.equal(bc.overlay, "dance");

  bc.setLocomotion("drag");
  step(bc, 20, "drag");
  assert.equal(bc.overlay, "surprised");
  const r2 = bc.triggerOverlay("petting");
  assert.equal(r2.status, "rejected");
  assert.equal(r2.reason, "drag_priority");
  const R = BehaviorController.ACTION_RULES;
  assert.ok(R.drag.priority > R.fall.priority && R.fall.priority > R.dance.priority && R.dance.priority > R.sleep.priority && R.sleep.priority > R.walk.priority && R.walk.priority > R.double_blink.priority);
});

test("priority: sleeping rejects interactions unless wake (forced)", () => {
  const bc = new BehaviorController();
  bc.setLocomotion("sleep");
  assert.equal(bc.triggerOverlay("happy").status, "rejected");
  assert.equal(bc.triggerOverlay("wake", 0.18, 1, 0.35, true).accepted, true);
});

test("crossfade: happy -> shy overlaps smoothly with small per-frame change", () => {
  const bc = new BehaviorController();
  bc.triggerOverlay("happy", 0.2, 1.5, 0.35);
  step(bc, 30);
  const r = bc.triggerOverlay("shy", 0.28, 1.5, 0.35);
  assert.equal(r.status, "replaced");
  assert.equal(r.mode, "crossfade");
  let overlap = false, maxJump = 0;
  let prev = bc.getOverlayWeights();
  for (let i = 0; i < 40; i++) {
    step(bc, 1);
    const w = bc.getOverlayWeights();
    if (w.happy > 0.15 && w.shy > 0.15) overlap = true;
    maxJump = Math.max(maxJump, Math.abs(w.happy - prev.happy), Math.abs(w.shy - prev.shy));
    prev = w;
  }
  assert.ok(overlap, "old and new overlay overlap during crossfade");
  assert.ok(maxJump < 0.12, "max per-frame jump " + maxJump);
  const end = bc.getOverlayWeights();
  assert.equal(end.happy, 0);
  assert.ok(end.shy > 0.99);
});

test("crossfade: petting -> happy handoff is accepted (natural衔接)", () => {
  const bc = new BehaviorController();
  bc.triggerOverlay("petting", 0.2, 1.5, 0.35);
  step(bc, 25);
  const r = bc.triggerOverlay("happy", 0.24, 1.5, 0.35);
  assert.equal(r.accepted, true);
  assert.equal(r.mode, "handoff");
});

test("interrupt: dance -> drag yields immediately; duplicate request ignored", () => {
  const bc = new BehaviorController();
  bc.triggerOverlay("dance", 0.2, 3.0, 0.4);
  step(bc, 30);
  bc.setLocomotion("drag");
  step(bc, 12);
  const w = bc.getOverlayWeights();
  assert.ok(w.dance < 0.1, "dance yielded: " + w.dance);
  assert.ok(w.surprised > 0.8);
  const bc2 = new BehaviorController();
  bc2.triggerOverlay("happy");
  const dup = bc2.triggerOverlay("happy");
  assert.equal(dup.status, "ignored");
  assert.equal(dup.accepted, false);
});

test("weights return to 0 after overlays finish; no residue", () => {
  const bc = new BehaviorController();
  for (const n of ["happy", "shy", "pout", "dance"]) { bc.triggerOverlay(n, 0.2, 0.5, 0.3, n === "dance"); step(bc, 20); }
  bc.setLocomotion("drag"); step(bc, 10); bc.setLocomotion("idle");
  step(bc, 600);
  assert.equal(weightsSum(bc), 0);
  assert.equal(bc.overlay, "none");
  assert.equal(bc.overlayState.pending, null);
});

test("rejected / ignored requests produce no effects or bubbles", () => {
  const bc = new BehaviorController();
  bc.triggerOverlay("dance", 0.2, 3.0, 0.4);
  step(bc, 20);
  const rej = bc.triggerOverlay("happy", 0.2, 1.2, 0.35);
  assert.deepEqual(RT.interactionSideEffects(rej, "happy"), { effect: false, bubble: false, sound: false });
  const ign = bc.triggerOverlay("dance");
  assert.equal(ign.status, "continued"); // same action still running: extended, no new burst
  assert.deepEqual(RT.interactionSideEffects(ign, "dance"), { effect: false, bubble: false, sound: false });
  const ign2 = bc.triggerOverlay("dance"); // immediate repeat -> debounced duplicate
  assert.equal(ign2.status, "ignored");
  assert.deepEqual(RT.interactionSideEffects(ign2, "dance"), { effect: false, bubble: false, sound: false });
  assert.deepEqual(RT.interactionSideEffects(ign, "dance"), { effect: false, bubble: false, sound: false });
  const ok = bc.triggerOverlay("surprised", 0.1, 1, 0.3, true);
  assert.equal(RT.interactionSideEffects(ok, "surprised").effect, true);
  assert.deepEqual(RT.interactionSideEffects({ status: "continued", accepted: true }, "happy"), { effect: false, bubble: false, sound: false });
  assert.equal(RT.interactionSideEffects({ status: "continued", accepted: true }, "petting").effect, true);
});
