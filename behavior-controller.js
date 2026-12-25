// Restrained autonomous BehaviorController + Locomotion/Overlay state machine (v2.2.1)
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

  // Overlay priorities (higher wins / can interrupt lower; single active overlay avoids parameter conflict)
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
      this.locomotion = "idle";   // idle | walk | sit | fall | sleep | drag
      this.sitSource = "none";    // none | autonomous | perch | manual
      this.overlay = "none";      // none | happy | shy | pout | surprised | petting | dance | wake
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
      this.lastBehavior = null;
      this.cooldowns = {}; // behaviorName -> expiresAtSec
      this.clock = 0;
      this.nextDecisionAt = 11 + Math.random() * 10;
      this.lastUserInteractionAt = 0;

      // History log (capped to 120 entries, zero memory leak)
      this.log = [];
    }

    getPersonality(charId) {
      return PERSONALITY[charId] || PERSONALITY.ziye;
    }

    // Complete state cleanup for character switching (preserves perched window if any)
    resetForCharacterSwitch(charId, perched = false) {
      this.clearOverlay(true);
      this.behavior = "calm";
      this.behaviorRemaining = 0;
      this.behaviorTotal = 0;
      this.behaviorMeta = {};
      this.lastBehavior = null;
      this.cooldowns = {};
      this.locomotion = perched ? "sit" : "idle";
      this.sitSource = perched ? "perch" : "none";
      const [lo, hi] = this.getPersonality(charId).baseInterval;
      this.nextDecisionAt = this.clock + lo * 0.7 + Math.random() * (hi - lo) * 0.6;
    }

    // Explicit interrupt policy when user interacts (User > Autonomous)
    // - autonomous ground sit_rest: cancel behavior & trigger smooth stand-up (overlay plays in parallel)
    // - perched window sit: keep seated, cancel non-posture behavior timer only
    // - autonomous walk: keep walking so overlay (e.g. happy) composes with walk; drag/fall/sleep cancels walk
    // - subtle idle behaviors (zone_out/look_edge/head_tilt/short_doze/double_blink): cancel cleanly
    noteUserInteraction(onAction) {
      this.lastUserInteractionAt = this.clock;
      // Grace period after user interaction so autonomous behaviors don't steal focus
      const graceUntil = this.clock + 14 + Math.random() * 8;
      if (this.nextDecisionAt < graceUntil) this.nextDecisionAt = graceUntil;

      const wasAutonomousSit =
        (this.behavior === "sit_rest" && this.sitSource !== "perch") ||
        (this.locomotion === "sit" && this.sitSource === "autonomous");

      if (wasAutonomousSit) {
        this.behavior = "calm";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
        this.sitSource = "none";
        if (onAction) onAction("stand_up", { reason: "user_interaction" });
        return;
      }

      if (this.behavior === "walk" && this.locomotion === "walk") {
        // Let normal click/pet overlay compose with walking instead of abruptly freezing walk
        return;
      }

      if (this.behavior !== "calm" && this.behavior !== "sleep") {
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

      // Drag / fall override walk & autonomous behaviors immediately
      if (next === "drag" || next === "fall") {
        this.behavior = "calm";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
        this.triggerOverlay("surprised", 0.14, 99, 0.25, true);
      } else if (next === "sleep") {
        this.clearOverlay(true);
        this.behavior = "sleep";
        this.behaviorRemaining = 0;
        this.behaviorMeta = {};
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
          // Enforce quiet gap between autonomous behaviors so the pet isn't constantly fidgeting
          const quietGap = (9 + Math.random() * 8) * mult;
          if (this.nextDecisionAt < this.clock + quietGap) {
            this.nextDecisionAt = this.clock + quietGap;
          }
          if (ended === "sit_rest" && this.locomotion === "sit" && this.sitSource === "autonomous" && !ctx.perched && ctx.onAction) {
            this.sitSource = "none";
            ctx.onAction("stand_up", { reason: "timer_end" });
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
      this.nextDecisionAt = this.clock + (lo + Math.random() * (hi - lo)) * mult;

      // Filter eligible behaviors by cooldown, locomotion, quietMode, and no immediate repeat
      const eligible = [];
      for (const [name, baseW] of Object.entries(pers.weights)) {
        if ((this.cooldowns[name] || 0) > this.clock) continue;
        if (ctx.quietMode && (name === "walk" || name === "sit_rest")) continue;
        if (this.locomotion === "sit" && name === "sit_rest") continue;
        eligible.push([name, baseW]);
      }
      if (!eligible.length) return;

      // Avoid repeating the exact same behavior back-to-back when alternatives exist
      const pool = eligible.length > 1
        ? eligible.filter(([name]) => name !== this.lastBehavior)
        : eligible;
      let totalW = 0;
      for (const [, w] of pool) totalW += w;
      if (totalW <= 0) return;

      let roll = Math.random() * totalW;
      let chosen = pool[0][0];
      for (const [name, w] of pool) {
        roll -= w;
        if (roll <= 0) { chosen = name; break; }
      }

      // Execute chosen restrained behavior + set long cooldowns for natural pacing
      let dur = 3.0;
      let cd = 30;
      const meta = {};
      if (chosen === "zone_out") {
        dur = 4.5 + Math.random() * 4.0;
        cd = 34;
      } else if (chosen === "look_edge") {
        dur = 2.8 + Math.random() * 2.4;
        cd = 28;
        meta.dirX = Math.random() < 0.5 ? -0.75 : 0.75;
        meta.dirY = (Math.random() - 0.5) * 0.30;
      } else if (chosen === "head_tilt") {
        dur = 2.8 + Math.random() * 2.2;
        cd = 38;
        meta.tilt = (Math.random() < 0.5 ? -1 : 1) * (0.044 + Math.random() * 0.024);
      } else if (chosen === "double_blink") {
        dur = 1.0;
        cd = 45;
      } else if (chosen === "short_doze") {
        dur = 4.2 + Math.random() * 3.0;
        cd = 65;
      } else if (chosen === "sit_rest") {
        dur = 7.5 + Math.random() * 6.0;
        cd = 65;
      } else if (chosen === "walk") {
        dur = 3.0 + Math.random() * 3.8;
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

  window.BehaviorController = BehaviorController;
})();
