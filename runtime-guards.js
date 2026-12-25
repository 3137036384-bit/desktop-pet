// Shared runtime guards (v2.2.3): frame dt clamp, sleep downclock rates, character-switch gate,
// interaction side-effect policy. Loaded by index.html in the browser and by node:test in Node.
(() => {
  // Clamp a raw frame delta (seconds). Large gaps (sleep timer ticks, wake, hidden window)
  // never produce a jump bigger than maxDt.
  function computeFrameDt(nowMs, prevMs, maxDt = 0.1) {
    const raw = (nowMs - prevMs) / 1000;
    if (!Number.isFinite(raw) || raw < 0) return 0;
    return Math.min(maxDt, raw);
  }

  // Three-layer scheduler rates (behavior / physics / draw)
  function ratesForState({ deepSleep, isActive }) {
    if (deepSleep) return { behaviorMs: Infinity, rigMs: 96, frameMs: 96, useSleepTimer: true };
    if (isActive) return { behaviorMs: 0, rigMs: 0, frameMs: 15, useSleepTimer: false };
    return { behaviorMs: 100, rigMs: 32, frameMs: 41, useSleepTimer: false };
  }

  // Monotonic token gate: only the newest async character switch may commit.
  function createSwitchGate(initial = null) {
    let token = 0;
    let active = initial;
    return {
      begin() { return ++token; },
      isCurrent(t) { return t === token; },
      commit(t, id) {
        if (t !== token) return false;
        active = id;
        return true;
      },
      get active() { return active; },
      get token() { return token; },
    };
  }

  // Side effects bound to an interaction result (v2.2.2 unified feedback entry).
  // rejected / ignored -> nothing; continued -> only petting keeps its tactile pulse.
  function interactionSideEffects(result, type) {
    const none = { effect: false, bubble: false, sound: false };
    if (!result || !result.accepted) return none;
    if (result.status === "started" || result.status === "replaced") return { effect: true, bubble: true, sound: true };
    if (result.status === "continued" && type === "petting") return { effect: true, bubble: true, sound: false };
    return none;
  }

  const api = { computeFrameDt, ratesForState, createSwitchGate, interactionSideEffects };
  const root = typeof window !== "undefined" ? window : globalThis;
  root.PetRuntime = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
