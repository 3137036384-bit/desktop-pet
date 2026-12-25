// Restrained autonomous BehaviorController + Overlay Crossfade & Declarative Priority Rules (v2.2.2)
// v2.2.3: explicit quiet-mode rules, injectable seeded RNG (mulberry32), debug-only decision log
(() => {
  const PERSONALITY = {
    ziye: {
      weights: { zone_out: 3.2, look_edge: 2.0, head_tilt: 1.8, double_blink: 1.4, sit_rest: 2.4, walk: 0.9, short_doze: 1.6 },
      happyScale: 0.88,
      baseInterval: [16, 30],
    },
    baijing: {
      weights: { zone_out: 1.8, look_edge: 2.1, head_tilt: 2.2, double_blink: 1.4, sit_rest: 1.4, walk: 2.5, short_doze: 1.0 },
      happyScale: 1.12,
      baseInterval: [12, 24],
    },
  };

  const FREQ_MULT = { low: 1.75, medium: 1.0, high: 0.6 };

  // Declarative action priority & interrupt rules (v2.2.2 Section 一.3)
  // Priority tiers: drag (100) > physics (85) > user interaction (60) > sleep/wake (50) > autonomous (20) > plain expression (10)
  const ACTION_RULES = {
    // Highest: user drag
    drag:       { tier: "drag",        priority: 100, interruptible: false, resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: false, returnState: "fall_or_idle" },
    // Very high: physics & window-edge states
    fall:       { tier: "physics",     priority: 85,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: false, returnState: "perch_or_idle" },
    surprised:  { tier: "physics",     priority: 80,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    // High: user active interactions
    dance:      { tier: "interaction", priority: 66,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    petting:    { tier: "interaction", priority: 62,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    pout:       { tier: "interaction", priority: 60,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    shy:        { tier: "interaction", priority: 58,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    happy:      { tier: "interaction", priority: 56,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    // Special: sleep & wake dedicated rules
    sleep:      { tier: "sleep_wake",  priority: 50,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: false, returnState: "perch_or_idle" },
    wake:       { tier: "sleep_wake",  priority: 52,  interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "posture" },
    // Low: autonomous behaviors
    walk:         { tier: "autonomous", priority: 22, interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: false, returnState: "idle" },
    sit_rest:     { tier: "autonomous", priority: 20, interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: false, returnState: "idle" },
    perch_rest:   { tier: "autonomous", priority: 24, interruptible: true,  resumeAfterInterrupt: true,  queueable: false, coPlayWithLocomotion: true,  returnState: "perch" },
    short_doze:   { tier: "autonomous", priority: 18, interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "calm" },
    zone_out:     { tier: "autonomous", priority: 16, interruptible: true,  resumeAfterInterrupt: true,  queueable: false, coPlayWithLocomotion: true,  returnState: "calm" },
    look_edge:    { tier: "autonomous", priority: 16, interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "calm" },
    head_tilt:    { tier: "autonomous", priority: 15, interruptible: true,  resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true,  returnState: "calm" },
    double_blink: { tier: "expression", priority: 10, interruptible: true,  resumeAfterInterrupt: false, queueable: true,  coPlayWithLocomotion: true,  returnState: "calm" },
  };

  // Explicit overlay transition table (v2.2.2 Section 一.1)
  // mode: crossfade | fast_enter | immediate_yield | handoff | smooth_exit
  const TRANSITION_TABLE = {
    "happy->shy":       { mode: "crossfade",       exitSec: 0.34, enterSec: 0.30, allowOverride: true },
    "happy->petting":   { mode: "crossfade",       exitSec: 0.30, enterSec: 0.26, allowOverride: true },
    "shy->pout":        { mode: "crossfade",       exitSec: 0.30, enterSec: 0.26, allowOverride: true },
    "petting->pout":    { mode: "crossfade",       exitSec: 0.28, enterSec: 0.24, allowOverride: true },
    "none->surprised":  { mode: "fast_enter",      exitSec: 0.08, enterSec: 0.11, allowOverride: true },
    "dance->surprised": { mode: "immediate_yield", exitSec: 0.14, enterSec: 0.12, allowOverride: true },
    "petting->happy":   { mode: "handoff",         exitSec: 0.32, enterSec: 0.26, allowOverride: true },
    "shy->happy":       { mode: "handoff",         exitSec: 0.30, enterSec: 0.26, allowOverride: true },
    "surprised->none":  { mode: "smooth_exit",     exitSec: 0.36, enterSec: 0.00, allowOverride: true },
  };

  // ---- Reproducible randomness (v2.2.3 Section 二.2) ----
  // mulberry32 PRNG. createRandom(seed) -> () => [0,1). Accepts numbers or strings (hashed).
  function hashSeed(seed) {
    if (typeof seed === "number" && Number.isFinite(seed)) return seed >>> 0;
    const str = String(seed);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createRandom(seed) {
    if (seed === undefined || seed === null || seed === "") return Math.random;
    let a = hashSeed(seed);
    const fn = function mulberry32() {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    fn.seeded = true;
    fn.seed = seed;
    return fn;
  }

  // Quiet mode rules (v2.2.3 Section 二.1): explicit allow/deny lists instead of lower probability.
  const QUIET_RULES = {
    blockedBehaviors: ["walk", "sit_rest", "look_edge", "head_tilt", "short_doze"],
    allowedBehaviors: ["double_blink", "zone_out"], // subtle idle life only
    blockedProactive: ["perch_climb", "random_talk", "random_bubble", "startup_greeting"],
    kept: ["blink", "gaze_wander", "hair_skirt_motion", "pet", "click", "poke", "drag", "user_reminders", "menu_say"],
    rampSec: 60, // after turning quiet off, autonomous activity ramps back over ~60 s
  };

  function easeInOut(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  }

  function makeEmptySlot() {
    return { name: "none", phase: "none", weight: 0, clock: 0, enter: 0.22, loop: 1.2, exit: 0.35, exitStartWeight: 1 };
  }

  class BehaviorController {
    // options: { rng, seed, debug }
    constructor(options = {}) {
      this.rng = typeof options.rng === "function" ? options.rng : createRandom(options.seed);
      this.seed = options.seed !== undefined ? options.seed : (this.rng && this.rng.seeded ? this.rng.seed : null);
      this.debugEnabled = Boolean(options.debug);
      this.decisionLog = [];
      this.lastDecision = null;

      // Quiet mode state: quietMode flag, finishing current walk/sit, ramp-back after turning off
      this.quietMode = false;
      this.quietFinishing = false;
      this.quietRampStart = -1e9;
      // Orthogonal state dimensions
      this.locomotion = "idle";   // idle | walk | sit | fall | sleep | drag
      this.sitSource = "none";    // none | autonomous | perch | manual

      // Separate current & pending overlay lifecycle (Enter / Loop / Exit / Blend)
      this.overlayState = {
        current: makeEmptySlot(),
        pending: null,
        mode: "none", // none | single | crossfade | handoff | immediate_yield | fast_enter | smooth_exit
      };
      this._lastOverlayTrigger = { name: "none", at: -999 };

      // Current lightweight autonomous behavior + optional resumable perched rest
      this.behavior = "calm";
      this.behaviorRemaining = 0;
      this.behaviorTotal = 0;
      this.behaviorMeta = {};
      this.pausedBehavior = null; // { name, remaining, total, meta } for resumeAfterInterrupt (e.g. perched rest)
      this.lastBehavior = null;
      this.cooldowns = {};
      this.clock = 0;
      this.nextDecisionAt = 11 + this.rng() * 10;
      this.lastUserInteractionAt = 0;

      // History log (capped to 120 entries, zero memory leak)
      this.log = [];
    }

    // Backward-compatible getters for existing callers & debug HUD
    get overlay() {
      const s = this.overlayState;
      if (s.pending && s.pending.name !== "none") return s.pending.name;
      return s.current.name;
    }
    get overlayPhase() {
      const s = this.overlayState;
      if (s.pending && s.pending.name !== "none") return "blend:" + s.pending.phase;
      return s.current.phase;
    }
    get overlayWeight() {
      const s = this.overlayState;
      if (s.pending && s.pending.name !== "none") return s.pending.weight;
      return s.current.weight;
    }

    getActionRule(name) {
      return ACTION_RULES[name] || { tier: "expression", priority: 10, interruptible: true, resumeAfterInterrupt: false, queueable: false, coPlayWithLocomotion: true, returnState: "calm" };
    }

    getPersonality(charId) {
      return PERSONALITY[charId] || PERSONALITY.ziye;
    }

    // Returns smooth per-overlay weights for rig-engine.js crossfade & channel blending
    getOverlayWeights() {
      const w = { happy: 0, shy: 0, pout: 0, surprised: 0, petting: 0, dance: 0, wake: 0 };
      const cur = this.overlayState.current;
      const pen = this.overlayState.pending;
      if (cur && cur.name !== "none" && cur.name in w) w[cur.name] = Math.max(w[cur.name], cur.weight);
      if (pen && pen.name !== "none" && pen.name in w) w[pen.name] = Math.max(w[pen.name], pen.weight);
      return w;
    }

    random() { return this.rng(); }

    setRng(rng, seed) {
      this.rng = typeof rng === "function" ? rng : createRandom(seed);
      this.seed = seed !== undefined ? seed : null;
    }

    setDebug(enabled) {
      this.debugEnabled = Boolean(enabled);
      if (!this.debugEnabled) { this.decisionLog = []; this.lastDecision = null; }
    }

    // ---- Quiet mode (explicit rules) ----
    setQuietMode(on) {
      on = Boolean(on);
      if (on === this.quietMode) return { changed: false, quietMode: this.quietMode };
      this.quietMode = on;
      if (on) {
        this.quietRampStart = -1e9;
        const walking = this.locomotion === "walk" || this.behavior === "walk";
        const sitting = this.locomotion === "sit" && this.sitSource === "autonomous";
        // Do not cut the current walk / autonomous sit: let it finish naturally, then quiet idle
        this.quietFinishing = walking || sitting;
        this.pausedBehavior = null;
      } else {
        this.quietFinishing = false;
        // Gradual ramp back: wait a little, then scale activity up over QUIET_RULES.rampSec
        this.quietRampStart = this.clock;
        const resumeAt = this.clock + 6 + this.rng() * 6;
        if (this.nextDecisionAt < resumeAt) this.nextDecisionAt = resumeAt;
      }
      if (this.debugEnabled) {
        this._logDecision({ kind: "quiet_mode", on, finishing: this.quietFinishing, locomotion: this.locomotion, behavior: this.behavior });
      }
      return { changed: true, quietMode: on, finishing: this.quietFinishing };
    }

    // 0..1 ramp factor for autonomous activity (1 = normal)
    getQuietRamp() {
      if (this.quietMode) return 0;
      const t = this.clock - this.quietRampStart;
      if (t >= QUIET_RULES.rampSec) return 1;
      return Math.max(0.05, t / QUIET_RULES.rampSec);
    }

    isQuietSettled() {
      return this.quietMode && !this.quietFinishing;
    }

    // Gate for renderer-side proactive actions (perch climb, random bubbles, startup greeting)
    allowsProactive(kind) {
      if (!this.quietMode) return true;
      return !QUIET_RULES.blockedProactive.includes(kind) && kind !== "walk" && kind !== "sit_rest";
    }

    getQuietState() {
      return {
        quietMode: this.quietMode,
        finishing: this.quietFinishing,
        ramp: +this.getQuietRamp().toFixed(2),
        phase: this.quietMode ? (this.quietFinishing ? "finishing" : "quiet") : (this.getQuietRamp() < 1 ? "ramping" : "normal"),
      };
    }

    _logDecision(entry) {
      if (!this.debugEnabled) return;
      entry.t = Math.round(this.clock * 10) / 10;
      this.decisionLog.push(entry);
      if (this.decisionLog.length > 60) this.decisionLog.shift();
      if (entry.kind !== "quiet_mode") this.lastDecision = entry;
    }

    // Complete state cleanup for character switching (preserves perched window if any)
    resetForCharacterSwitch(charId, perched = false) {
      this.clearOverlay(true);
      this.behavior = "calm";
      this.behaviorRemaining = 0;
      this.behaviorTotal = 0;
      this.behaviorMeta = {};
      this.pausedBehavior = null;
      this.lastBehavior = null;
      this.cooldowns = {};
      this.locomotion = perched ? "sit" : "idle";
      this.sitSource = perched ? "perch" : "none";
      this.quietFinishing = false;
      const [lo, hi] = this.getPersonality(charId).baseInterval;
      this.nextDecisionAt = this.clock + lo * 0.7 + this.rng() * (hi - lo) * 0.6;
    }

    // Explicit interrupt policy when user interacts (User > Autonomous)
    noteUserInteraction(onAction) {
      this.lastUserInteractionAt = this.clock;
      const graceUntil = this.clock + 14 + this.rng() * 8;
      if (this.nextDecisionAt < graceUntil) this.nextDecisionAt = graceUntil;

      const wasAutonomousSit =
        (this.behavior === "sit_rest" && this.sitSource !== "perch") ||
        (this.locomotion === "sit" && this.sitSource === "autonomous");

      if (wasAutonomousSit) {
        this.behavior = "calm";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
        this.pausedBehavior = null;
        this.sitSource = "none";
        if (onAction) onAction("stand_up", { reason: "user_interaction" });
        return;
      }

      if (this.behavior === "walk" && this.locomotion === "walk") {
        // Normal click/pet overlay composes with walking
        return;
      }

      if (this.behavior !== "calm" && this.behavior !== "sleep") {
        const rule = this.getActionRule(this.behavior);
        // If perched & resting (resumable), pause so pet can return to resting or idle after interaction ends
        if (this.sitSource === "perch" && rule.resumeAfterInterrupt && this.behaviorRemaining > 1.2) {
          this.pausedBehavior = {
            name: this.behavior,
            remaining: this.behaviorRemaining,
            total: this.behaviorTotal,
            meta: Object.assign({}, this.behaviorMeta),
          };
        }
        this.behavior = "calm";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
      }
    }

    // Explicit locomotion enter/exit & priority rules
    setLocomotion(next, opts = {}) {
      const prev = this.locomotion;
      if (next === "sit") {
        this.sitSource = opts.sitSource || (prev === "sit" ? this.sitSource : "autonomous");
      } else {
        this.sitSource = "none";
      }
      if (prev === next) return;
      this.locomotion = next;

      // Drag (100) / fall (85) override walk & autonomous behaviors immediately
      if (next === "drag" || next === "fall") {
        this.behavior = "calm";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
        this.pausedBehavior = null;
        this.triggerOverlay("surprised", 0.11, 99, 0.36, true);
      } else if (next === "sleep") {
        this.clearOverlay(true);
        this.behavior = "sleep";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
        this.pausedBehavior = null;
      } else {
        if (prev === "sleep") {
          this.behavior = "calm";
          this.behaviorRemaining = 0;
          this.behaviorMeta = {};
        }
        if (this.overlay === "surprised") {
          this.exitOverlayNow();
        }
      }
    }

    // Trigger overlay with explicit status result: started | continued | replaced | rejected | ignored
    triggerOverlay(name, enterSec = 0.24, loopSec = 1.4, exitSec = 0.36, force = false) {
      if (!name || name === "none") {
        return { status: "ignored", accepted: false, name: "none", prev: this.overlay, mode: "none", reason: "empty" };
      }

      // 1. Check locomotion priority gates (drag / sleep / fall)
      if (!force) {
        if (this.locomotion === "drag" && name !== "surprised") {
          return { status: "rejected", accepted: false, name, prev: this.overlay, mode: "none", reason: "drag_priority" };
        }
        if (this.locomotion === "fall" && name !== "surprised") {
          return { status: "rejected", accepted: false, name, prev: this.overlay, mode: "none", reason: "fall_priority" };
        }
        if (this.locomotion === "sleep" && name !== "wake") {
          return { status: "rejected", accepted: false, name, prev: this.overlay, mode: "none", reason: "sleep_locked" };
        }
      }

      const s = this.overlayState;
      const activeSlot = s.pending && s.pending.name !== "none" ? s.pending : s.current;
      const prevName = activeSlot.name;
      const prevPhase = activeSlot.phase;

      // 2. Duplicate / continuation check for the same overlay
      if (prevName === name && (prevPhase === "enter" || prevPhase === "loop")) {
        if (!force && this.clock - this._lastOverlayTrigger.at < 0.08 && this._lastOverlayTrigger.name === name) {
          return { status: "ignored", accepted: false, name, prev: prevName, mode: s.mode, reason: "duplicate_debounce" };
        }
        activeSlot.phase = "loop";
        activeSlot.clock = 0;
        activeSlot.loop = Math.max(0.05, loopSec);
        this._lastOverlayTrigger = { name, at: this.clock };
        return { status: "continued", accepted: true, name, prev: prevName, mode: s.mode };
      }

      // 3. Priority & transition-table check when another overlay is active
      const transKey = prevName + "->" + name;
      const trans = TRANSITION_TABLE[transKey] || null;
      const curPrio = prevName === "none" || prevPhase === "exit" ? 0 : this.getActionRule(prevName).priority;
      const newPrio = this.getActionRule(name).priority;

      if (!force && prevName !== "none" && prevPhase !== "exit") {
        const canHandoff = Boolean(trans && trans.allowOverride);
        if (newPrio < curPrio && !canHandoff) {
          return { status: "rejected", accepted: false, name, prev: prevName, mode: s.mode, reason: "lower_priority" };
        }
      }

      // 4. Start new overlay OR begin controlled crossfade / handoff / immediate_yield blend
      const finalEnter = Math.max(0.05, trans && trans.enterSec ? trans.enterSec : enterSec);
      const finalLoop = Math.max(0.05, loopSec);
      const finalExit = Math.max(0.08, exitSec);
      this._lastOverlayTrigger = { name, at: this.clock };

      if (prevName === "none" || activeSlot.weight <= 0.01) {
        const mode = trans ? trans.mode : "single";
        s.current = {
          name, phase: "enter", weight: 0, clock: 0,
          enter: finalEnter, loop: finalLoop, exit: finalExit, exitStartWeight: 1,
        };
        s.pending = null;
        s.mode = mode;
        return { status: "started", accepted: true, name, prev: "none", mode };
      }

      // If a pending overlay was already crossfading in, promote it to current before blending to the newest one
      if (s.pending && s.pending.name !== "none") {
        s.current = s.pending;
        s.pending = null;
      }

      const blendMode = trans ? trans.mode : "crossfade";
      const oldExitSec = Math.max(0.06, trans && trans.exitSec ? trans.exitSec : 0.28);
      s.current.phase = "exit";
      s.current.clock = 0;
      s.current.exit = oldExitSec;
      s.current.exitStartWeight = Math.max(0.05, s.current.weight);

      s.pending = {
        name, phase: "enter", weight: 0, clock: 0,
        enter: finalEnter, loop: finalLoop, exit: finalExit, exitStartWeight: 1,
      };
      s.mode = blendMode;
      return { status: "replaced", accepted: true, name, prev: prevName, mode: blendMode };
    }

    exitOverlayNow() {
      const s = this.overlayState;
      const target = s.pending && s.pending.name !== "none" ? s.pending : s.current;
      if (!target || target.name === "none" || target.phase === "exit") return;
      const trans = TRANSITION_TABLE[target.name + "->none"];
      target.phase = "exit";
      target.clock = 0;
      target.exitStartWeight = Math.max(0.05, target.weight);
      if (trans && trans.exitSec) {
        target.exit = trans.exitSec;
        s.mode = trans.mode;
      }
    }

    clearOverlay(immediate = false) {
      if (immediate) {
        this.overlayState.current = makeEmptySlot();
        this.overlayState.pending = null;
        this.overlayState.mode = "none";
      } else {
        this.exitOverlayNow();
      }
    }

    _advanceSlot(slot, dt) {
      if (!slot || slot.name === "none") return false;
      slot.clock += dt;
      if (slot.phase === "enter") {
        const p = Math.min(1, slot.clock / slot.enter);
        slot.weight = easeInOut(p);
        if (p >= 1) { slot.phase = "loop"; slot.clock = 0; slot.weight = 1; }
      } else if (slot.phase === "loop") {
        slot.weight = 1;
        if (slot.clock >= slot.loop) {
          slot.phase = "exit";
          slot.clock = 0;
          slot.exitStartWeight = 1;
        }
      } else if (slot.phase === "exit") {
        const p = Math.min(1, slot.clock / slot.exit);
        slot.weight = slot.exitStartWeight * (1 - easeInOut(p));
        if (p >= 1) {
          slot.name = "none";
          slot.phase = "none";
          slot.weight = 0;
          slot.clock = 0;
          return true; // finished
        }
      }
      return false;
    }

    update(dt, ctx) {
      // ctx: { charId, activityFreq, quietMode, userActive, perched, onAction(action, meta) }
      this.clock += dt;

      // 1. Advance current & pending overlay slots (Enter -> Loop -> Exit / Blend)
      const s = this.overlayState;
      const curFinished = this._advanceSlot(s.current, dt);
      const penFinished = s.pending ? this._advanceSlot(s.pending, dt) : false;

      if (curFinished && s.pending && s.pending.name !== "none") {
        s.current = s.pending;
        s.pending = null;
        s.mode = "single";
      } else if (penFinished) {
        s.pending = null;
        if (s.current.name === "none") s.mode = "none";
      } else if (curFinished && !s.pending) {
        s.mode = "none";
      }

      // If an overlay just finished and we had a resumable perched rest behavior, smoothly resume it
      if (
        s.current.name === "none" &&
        !s.pending &&
        this.pausedBehavior &&
        this.sitSource === "perch" &&
        this.locomotion === "sit" &&
        !ctx.userActive
      ) {
        const p = this.pausedBehavior;
        this.pausedBehavior = null;
        this.behavior = p.name;
        this.behaviorRemaining = p.remaining;
        this.behaviorTotal = p.total;
        this.behaviorMeta = p.meta;
      }

      // Quiet-mode bookkeeping runs even while asleep (sleep can start right after a walk ends)
      if (ctx.quietMode !== undefined && Boolean(ctx.quietMode) !== this.quietMode) {
        this.setQuietMode(ctx.quietMode);
      }
      if (this.quietMode && this.quietFinishing && this.locomotion !== "walk" && this.behavior !== "walk" &&
          !(this.locomotion === "sit" && this.sitSource === "autonomous") && this.behavior !== "sit_rest") {
        this.quietFinishing = false;
      }

      // Sleep stops autonomous behavior selection completely
      if (this.locomotion === "sleep") return;

      const mult = FREQ_MULT[ctx.activityFreq] || 1.0;

      // 2. Advance active lightweight behavior timer
      if (this.behaviorRemaining > 0) {
        this.behaviorRemaining = Math.max(0, this.behaviorRemaining - dt);
        if (this.behaviorRemaining === 0) {
          const ended = this.behavior;
          this.behavior = "calm";
          this.behaviorMeta = {};
          const quietGap = (9 + this.rng() * 8) * mult;
          if (this.nextDecisionAt < this.clock + quietGap) {
            this.nextDecisionAt = this.clock + quietGap;
          }
          if (ended === "sit_rest" && this.locomotion === "sit" && this.sitSource === "autonomous" && !ctx.perched && ctx.onAction) {
            this.sitSource = "none";
            ctx.onAction("stand_up", { reason: "timer_end" });
          }
          if (this.quietMode && this.quietFinishing && (ended === "sit_rest" || ended === "walk")) {
            this.quietFinishing = false;
          }
        }
      }

      // 3. Restrained autonomous behavior scheduling
      if (
        this.locomotion === "drag" ||
        this.locomotion === "fall" ||
        this.locomotion === "walk" ||
        this.overlay === "dance" ||
        this.overlay === "petting" ||
        ctx.userActive
      ) {
        return;
      }

      if (this.clock < this.nextDecisionAt || this.behaviorRemaining > 0) return;

      const pers = this.getPersonality(ctx.charId);
      const [lo, hi] = pers.baseInterval;
      const ramp = this.getQuietRamp();
      // Ramp-back after quiet mode: decisions are spaced further apart at first
      const rampStretch = ramp < 1 ? 1 + (1 - ramp) * 1.5 : 1;
      this.nextDecisionAt = this.clock + (lo + this.rng() * (hi - lo)) * mult * rampStretch;

      const quietSettled = this.isQuietSettled();
      const dbg = this.debugEnabled;
      const cand = dbg ? [] : null;
      const eligible = [];
      for (const [name, baseW] of Object.entries(pers.weights)) {
        const cdLeft = Math.max(0, (this.cooldowns[name] || 0) - this.clock);
        let reason = null;
        if (quietSettled && !QUIET_RULES.allowedBehaviors.includes(name)) reason = "quiet_mode";
        else if (this.quietMode && QUIET_RULES.blockedBehaviors.includes(name)) reason = "quiet_mode";
        else if (cdLeft > 0) reason = "cooldown";
        else if (this.locomotion === "sit" && name === "sit_rest") reason = "already_sitting";
        let w = baseW;
        // Ramp-back: large proactive moves (walk / sit) come back more slowly than small idle motions
        if (!reason && ramp < 1 && (name === "walk" || name === "sit_rest")) w = baseW * ramp * ramp;
        if (dbg) cand.push({ name, baseWeight: baseW, weight: +w.toFixed(3), cooldownLeft: +cdLeft.toFixed(1), eligible: !reason, reason: reason || null });
        if (!reason) eligible.push([name, w]);
      }
      if (!eligible.length) {
        if (dbg) this._logDecision({ kind: "decision", candidates: cand, picked: null, reason: quietSettled ? "quiet_mode_idle" : "no_eligible_candidate", ramp: +ramp.toFixed(2) });
        return;
      }

      let pool = eligible;
      if (eligible.length > 1) {
        pool = eligible.filter(([name]) => name !== this.lastBehavior);
        if (dbg && pool.length !== eligible.length) {
          const c = cand.find((x) => x.name === this.lastBehavior);
          if (c) { c.eligible = false; c.reason = "repeat_of_last"; }
        }
      }
      let totalW = 0;
      for (const [, w] of pool) totalW += w;
      if (totalW <= 0) return;

      let roll = this.rng() * totalW;
      const rollValue = roll;
      let chosen = pool[0][0];
      for (const [name, w] of pool) {
        roll -= w;
        if (roll <= 0) { chosen = name; break; }
      }

      if (dbg) {
        for (const c of cand) {
          if (c.name === chosen) c.reason = "picked";
          else if (c.eligible && !c.reason) c.reason = "lost_weighted_roll";
        }
        this._logDecision({ kind: "decision", candidates: cand, totalWeight: +totalW.toFixed(3), roll: +rollValue.toFixed(3), picked: chosen, ramp: +ramp.toFixed(2), quiet: this.getQuietState().phase });
      }

      let dur = 3.0;
      let cd = 30;
      const meta = {};
      if (chosen === "zone_out") {
        dur = 4.5 + this.rng() * 4.0;
        cd = 34;
      } else if (chosen === "look_edge") {
        dur = 2.8 + this.rng() * 2.4;
        cd = 28;
        meta.dirX = this.rng() < 0.5 ? -0.75 : 0.75;
        meta.dirY = (this.rng() - 0.5) * 0.30;
      } else if (chosen === "head_tilt") {
        dur = 2.8 + this.rng() * 2.2;
        cd = 38;
        meta.tilt = (this.rng() < 0.5 ? -1 : 1) * (0.044 + this.rng() * 0.024);
      } else if (chosen === "double_blink") {
        dur = 1.0;
        cd = 45;
      } else if (chosen === "short_doze") {
        dur = 4.2 + this.rng() * 3.0;
        cd = 65;
      } else if (chosen === "sit_rest") {
        dur = 7.5 + this.rng() * 6.0;
        cd = 65;
      } else if (chosen === "walk") {
        dur = 3.0 + this.rng() * 3.8;
        cd = 45 * mult;
      }

      this.behavior = chosen;
      this.lastBehavior = chosen;
      this.behaviorTotal = dur;
      this.behaviorRemaining = dur;
      this.behaviorMeta = meta;
      this.cooldowns[chosen] = this.clock + cd;

      this.log.push({ t: Math.round(this.clock * 10) / 10, behavior: chosen, dur: Math.round(dur * 10) / 10, locomotion: this.locomotion });
      if (this.log.length > 120) this.log.shift();

      if (ctx.onAction) ctx.onAction(chosen, { durationMs: dur * 1000, meta });
    }
  }

  BehaviorController.ACTION_RULES = ACTION_RULES;
  BehaviorController.TRANSITION_TABLE = TRANSITION_TABLE;
  BehaviorController.createRandom = createRandom;
  BehaviorController.QUIET_RULES = QUIET_RULES;
  const root = typeof window !== "undefined" ? window : globalThis;
  root.BehaviorController = BehaviorController;
  if (typeof module !== "undefined" && module.exports) module.exports = BehaviorController;
})();
