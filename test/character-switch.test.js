// Character switching tests (v2.2.3): rapid switching, stale async results, cleanup & init.
// Mirrors renderer.js applyCharacter(): begin token -> await asset load -> commit only if still current -> reset state.
const test = require("node:test");
const assert = require("node:assert/strict");
const BehaviorController = require("../behavior-controller.js");
const RT = require("../runtime-guards.js");

function makePet() {
  const gate = RT.createSwitchGate("ziye");
  const bc = new BehaviorController({ seed: 5 });
  const loads = [];
  const loadDelay = { ziye: 5, baijing: 5 };
  const pet = {
    gate, bc, loads, loadDelay,
    particles: [],
    timers: [],
    async applyCharacter(id, delayMs) {
      const token = gate.begin();
      loads.push(id);
      await new Promise((r) => setTimeout(r, delayMs !== undefined ? delayMs : loadDelay[id]));
      if (!gate.isCurrent(token)) return { committed: false, id };
      const wasSleeping = bc.locomotion === "sleep";
      pet.timers.forEach(clearTimeout); pet.timers = [];
      if (!gate.commit(token, id)) return { committed: false, id };
      bc.resetForCharacterSwitch(id, false);
      pet.particles = [];
      pet.wokeFromSleep = wasSleeping;
      return { committed: true, id };
    },
  };
  return pet;
}

test("rapid switching: only the newest request commits, stale async loads are discarded", async () => {
  const pet = makePet();
  const results = await Promise.all([
    pet.applyCharacter("baijing", 40),
    pet.applyCharacter("ziye", 30),
    pet.applyCharacter("baijing", 20),
    pet.applyCharacter("ziye", 60), // slow but newest
    pet.applyCharacter("baijing", 5),
  ]);
  assert.deepEqual(results.map((r) => r.committed), [false, false, false, false, true]);
  assert.equal(pet.gate.active, "baijing");
});

test("rapid switching: an older slow load finishing last cannot overwrite the newer character", async () => {
  const pet = makePet();
  const slow = pet.applyCharacter("baijing", 50);
  await new Promise((r) => setTimeout(r, 5));
  const fast = pet.applyCharacter("ziye", 5);
  const [a, b] = await Promise.all([slow, fast]);
  assert.equal(b.committed, true);
  assert.equal(a.committed, false);
  assert.equal(pet.gate.active, "ziye");
});

test("cleanup & init: switching clears overlays, behaviors, cooldowns, paused rest and sleep state", () => {
  const bc = new BehaviorController({ seed: 8 });
  bc.setLocomotion("sleep");
  assert.equal(bc.locomotion, "sleep");
  bc.setLocomotion("idle");
  bc.triggerOverlay("dance", 0.2, 3, 0.4);
  bc.behavior = "zone_out"; bc.behaviorRemaining = 3;
  bc.cooldowns.walk = 999;
  bc.lastBehavior = "walk";
  bc.pausedBehavior = { name: "zone_out", remaining: 2, total: 4, meta: {} };
  for (let i = 0; i < 10; i++) bc.update(1 / 60, { userActive: true });
  bc.resetForCharacterSwitch("baijing", false);
  assert.equal(bc.overlay, "none");
  assert.equal(Object.values(bc.getOverlayWeights()).reduce((a, b) => a + b, 0), 0);
  assert.equal(bc.behavior, "calm");
  assert.equal(bc.behaviorRemaining, 0);
  assert.deepEqual(bc.cooldowns, {});
  assert.equal(bc.lastBehavior, null);
  assert.equal(bc.pausedBehavior, null);
  assert.equal(bc.locomotion, "idle");
  assert.equal(bc.sitSource, "none");
  assert.ok(bc.nextDecisionAt > bc.clock, "new character starts with a fresh decision delay");

  bc.setLocomotion("sit", { sitSource: "perch" });
  bc.resetForCharacterSwitch("ziye", true);
  assert.equal(bc.locomotion, "sit", "perched window is preserved across switch");
  assert.equal(bc.sitSource, "perch");
});

test("cleanup: quiet mode setting survives a character switch", () => {
  const bc = new BehaviorController({ seed: 1 });
  bc.setQuietMode(true);
  bc.resetForCharacterSwitch("baijing", false);
  assert.equal(bc.quietMode, true);
});

test("renderer wiring: applyCharacter uses the switch gate and resets controller + rig", () => {
  const fs = require("node:fs");
  const src = fs.readFileSync(require("node:path").join(__dirname, "..", "renderer.js"), "utf8");
  const body = src.slice(src.indexOf("async function applyCharacter"), src.indexOf("function computeLook"));
  assert.match(body, /switchGate\.begin\(\)/);
  assert.match(body, /switchGate\.isCurrent\(token\)/);
  assert.match(body, /switchGate\.commit\(token, id\)/);
  assert.match(body, /bc\.resetForCharacterSwitch/);
  assert.match(body, /rig\.resetState/);
});
