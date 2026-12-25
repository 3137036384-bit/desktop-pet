// Restrained autonomous BehaviorController + Locomotion/Overlay state machine (v2.2)
(() => {
  const PERSONALITY = {
    ziye: {
      weights: { zone_out: 3.0, look_edge: 2.2, head_tilt: 2.0, double_blink: 2.0, sit_rest: 2.4, walk: 1.0, short_doze: 1.6 },
      happyScale: 0.88,
      baseInterval: [14, 28],
    },
    baijing: {
      weights: { zone_out: 1.8, look_edge: 2.2, head_tilt: 2.2, double_blink: 2.0, sit_rest: 1.5, walk: 2.4, short_doze: 1.1 },
      happyScale: 1.12,
      baseInterval: [11, 22],
    },
  };

  const FREQ_MULT = { low: 1.75, medium: 1.0, high: 0.6 };

  // Overlay priorities (higher wins / can interrupt lower)
  const OVERLAY_PRIO = {
    none: 0,
    wake: 2,
    happy: 3,
    shy: 3,
    pout: 4,
    petting: 5,
    dance: 6,
    surprised: 7,
  };

  function easeInOut(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  }

  class BehaviorController {
    constructor() {
      // Orthogonal state dimensions
      this.locomotion = "idle"; // idle | walk | sit | fall | sleep | drag
      this.overlay = "none";    // none | happy | shy | pout | surprised | petting | dance | wake
      this.overlayPhase = "none"; // none | enter | loop | exit
      this.overlayClock = 0;
      this.overlayEnter = 0.22;
      this.overlayLoop = 1.2;
      this.overlayExit = 0.35;
      this.overlayWeight = 0;

      // Current lightweight autonomous behavior
      this.behavior = "calm";
      this.behaviorRemaining = 0;
      this.behaviorTotal = 0;
      this.behaviorMeta = {};
      this.cooldowns = {}; // behaviorName -> expiresAtSec
      this.clock = 0;
      this.nextDecisionAt = 9 + Math.random() * 9;
      this.lastUserInteractionAt = 0;

      // History log (capped to 120 entries, zero memory leak)
      this.log = [];
    }

    getPersonality(charId) {
      return PERSONALITY[charId] || PERSONALITY.ziye;
    }

    noteUserInteraction() {
      this.lastUserInteractionAt = this.clock;
      // Grace period after user interaction so autonomous behaviors don't interrupt
      if (this.nextDecisionAt < this.clock + 12) {
        this.nextDecisionAt = this.clock + 12 + Math.random() * 8;
      }
      if (this.behavior !== "calm") {
        this.behavior = "calm";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
      }
    }

    setLocomotion(next) {
      if (this.locomotion === next) return;
      this.locomotion = next;
      // Drag / fall / sleep have clear priority over playful overlays
      if (next === "drag" || next === "fall") {
        this.triggerOverlay("surprised", 0.14, 99, 0.25, true);
      } else if (next === "sleep") {
        this.clearOverlay(true);
        this.behavior = "sleep";
        this.behaviorRemaining = 0;
      } else if (this.overlay === "surprised") {
        this.exitOverlayNow();
      }
    }

    triggerOverlay(name, enterSec = 0.22, loopSec = 1.4, exitSec = 0.38, force = false) {
      if (!force && (this.locomotion === "sleep" || this.locomotion === "drag") && name !== "surprised" && name !== "wake") {
        return false;
      }
      const curPrio = this.overlayPhase === "exit" ? 0 : (OVERLAY_PRIO[this.overlay] || 0);
      const newPrio = OVERLAY_PRIO[name] || 1;
      if (!force && newPrio < curPrio && this.overlay !== name) return false;

      if (this.overlay === name && (this.overlayPhase === "enter" || this.overlayPhase === "loop")) {
        // Smoothly extend current overlay (e.g. continuous petting)
        this.overlayPhase = "loop";
        this.overlayClock = 0;
        this.overlayLoop = loopSec;
        return true;
      }
      this.overlay = name;
      this.overlayPhase = "enter";
      this.overlayClock = 0;
      this.overlayEnter = Math.max(0.05, enterSec);
      this.overlayLoop = Math.max(0.05, loopSec);
      this.overlayExit = Math.max(0.08, exitSec);
      return true;
    }

    exitOverlayNow() {
      if (this.overlay === "none" || this.overlayPhase === "exit") return;
      this.overlayPhase = "exit";
      this.overlayClock = 0;
    }

    clearOverlay(immediate = false) {
      if (immediate) {
        this.overlay = "none";
        this.overlayPhase = "none";
        this.overlayWeight = 0;
        this.overlayClock = 0;
      } else {
        this.exitOverlayNow();
      }
    }

    update(dt, ctx) {
      // ctx: { charId, activityFreq, quietMode, userActive, perched, onAction(action, meta) }
      this.clock += dt;

      // 1. Advance overlay Enter -> Loop -> Exit with smooth easeInOut
      if (this.overlay !== "none") {
        this.overlayClock += dt;
        if (this.overlayPhase === "enter") {
          const p = Math.min(1, this.overlayClock / this.overlayEnter);
          this.overlayWeight = easeInOut(p);
          if (p >= 1) { this.overlayPhase = "loop"; this.overlayClock = 0; }
        } else if (this.overlayPhase === "loop") {
          this.overlayWeight = 1;
          if (this.overlayClock >= this.overlayLoop) { this.overlayPhase = "exit"; this.overlayClock = 0; }
        } else if (this.overlayPhase === "exit") {
          const p = Math.min(1, this.overlayClock / this.overlayExit);
          this.overlayWeight = 1 - easeInOut(p);
          if (p >= 1) {
            this.overlay = "none";
            this.overlayPhase = "none";
            this.overlayWeight = 0;
            this.overlayClock = 0;
          }
        }
      }

      // 2. Advance active lightweight behavior timer
      if (this.behaviorRemaining > 0) {
        this.behaviorRemaining = Math.max(0, this.behaviorRemaining - dt);
        if (this.behaviorRemaining === 0 && this.locomotion !== "sleep") {
          const ended = this.behavior;
          this.behavior = "calm";
          this.behaviorMeta = {};
          if (ended === "sit_rest" && this.locomotion === "sit" && !ctx.perched && ctx.onAction) {
            ctx.onAction("stand_up", {});
          }
        }
      }

      // 3. Restrained autonomous behavior scheduling
      if (
        this.locomotion === "sleep" ||
        this.locomotion === "drag" ||
        this.locomotion === "fall" ||
        this.overlay === "dance" ||
        this.overlay === "petting" ||
        ctx.userActive
      ) {
        return;
      }

      if (this.clock < this.nextDecisionAt || this.behaviorRemaining > 0) return;

      const pers = this.getPersonality(ctx.charId);
      const mult = FREQ_MULT[ctx.activityFreq] || 1.0;
      const [lo, hi] = pers.baseInterval;
      this.nextDecisionAt = this.clock + (lo + Math.random() * (hi - lo)) * mult;

      // Filter eligible behaviors by cooldown, locomotion, and quietMode
      const pool = [];
      let totalW = 0;
      for (const [name, baseW] of Object.entries(pers.weights)) {
        if ((this.cooldowns[name] || 0) > this.clock) continue;
        if (ctx.quietMode && (name === "walk" || name === "sit_rest")) continue;
        if (this.locomotion === "sit" && name === "sit_rest") continue;
        if (this.locomotion === "walk") continue;
        pool.push([name, baseW]);
        totalW += baseW;
      }
      if (!pool.length || totalW <= 0) return;

      let roll = Math.random() * totalW;
      let chosen = pool[0][0];
      for (const [name, w] of pool) {
        roll -= w;
        if (roll <= 0) { chosen = name; break; }
      }

      // Execute chosen restrained behavior + set cooldown
      let dur = 3.0;
      let cd = 25;
      const meta = {};
      if (chosen === "zone_out") {
        dur = 4.5 + Math.random() * 4.0;
        cd = 28;
      } else if (chosen === "look_edge") {
        dur = 2.6 + Math.random() * 2.2;
        cd = 22;
        meta.dirX = Math.random() < 0.5 ? -0.78 : 0.78;
        meta.dirY = (Math.random() - 0.5) * 0.35;
      } else if (chosen === "head_tilt") {
        dur = 2.8 + Math.random() * 2.2;
        cd = 24;
        meta.tilt = (Math.random() < 0.5 ? -1 : 1) * (0.048 + Math.random() * 0.028);
      } else if (chosen === "double_blink") {
        dur = 1.0;
        cd = 16;
      } else if (chosen === "short_doze") {
        dur = 4.2 + Math.random() * 3.0;
        cd = 55;
      } else if (chosen === "sit_rest") {
        dur = 7.0 + Math.random() * 6.0;
        cd = 55;
      } else if (chosen === "walk") {
        dur = 3.0 + Math.random() * 3.8;
        cd = 38 * mult;
      }

      this.behavior = chosen;
      this.behaviorTotal = dur;
      this.behaviorRemaining = dur;
      this.behaviorMeta = meta;
      this.cooldowns[chosen] = this.clock + cd;

      this.log.push({ t: Math.round(this.clock * 10) / 10, behavior: chosen, dur: Math.round(dur * 10) / 10, locomotion: this.locomotion });
      if (this.log.length > 120) this.log.shift();

      if (ctx.onAction) ctx.onAction(chosen, { durationMs: dur * 1000, meta });
    }
  }

  window.BehaviorController = BehaviorController;
})();
