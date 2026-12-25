// Live2D-like layered rig & spring-physics renderer v2.2.1 (fixed-timestep, low-compute sleep, state reset, 3-mode gaze)
(() => {
  const FIXED_DT = 1 / 60;
  const SLEEP_DT = 1 / 20;

  // Per-overlay parameter channel masks (v2.2.2): prevents parameter fighting when two overlays crossfade
  const OVERLAY_CHANNELS = {
    happy:     { headRot: 0.45, bodyTilt: 0.15, faceExpr: 1.0, arms: 0.25 },
    shy:       { headRot: 0.85, bodyTilt: 0.20, faceExpr: 1.0, arms: 0.20 },
    petting:   { headRot: 0.90, bodyTilt: 0.20, faceExpr: 1.0, arms: 0.20 },
    pout:      { headRot: 0.85, bodyTilt: 0.25, faceExpr: 1.0, arms: 0.15 },
    dance:     { headRot: 1.00, bodyTilt: 1.00, faceExpr: 0.9, arms: 1.00 },
    surprised: { headRot: 0.95, bodyTilt: 0.80, faceExpr: 1.0, arms: 0.70 },
    wake:      { headRot: 0.50, bodyTilt: 0.35, faceExpr: 0.8, arms: 0.90 },
  };

  class Spring {
    constructor(stiffness = 120, damping = 12) {
      this.k = stiffness;
      this.d = damping;
      this.x = 0;
      this.v = 0;
    }
    step(target, dt) {
      const f = (target - this.x) * this.k - this.v * this.d;
      this.v += f * dt;
      this.x += this.v * dt;
      if (this.x > 45) { this.x = 45; this.v = 0; }
      if (this.x < -45) { this.x = -45; this.v = 0; }
      return this.x;
    }
    impulse(dv) { this.v += dv; }
    reset() { this.x = 0; this.v = 0; }
  }

  function smoothstep(x) {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  }

  function clamp01(v) {
    if (!Number.isFinite(v) || v < 0.0005) return 0;
    return v > 1 ? 1 : v;
  }

  function drawBentStrip(ctx, img, bx, by, bw, bh, pivotY, bendPx, rotRad, strips = 10) {
    if (!img || bh <= 2) return;
    const span = Math.max(12, by + bh - pivotY);
    const sh = img.height / strips;
    const dh = bh / strips;
    for (let i = 0; i < strips; i++) {
      const sy = i * sh;
      const dy = by + i * dh;
      const midY = dy + dh * 0.5;
      const t = Math.max(0, (midY - pivotY) / span);
      const dx = bendPx * t * t + Math.sin(rotRad) * (midY - pivotY) * 0.45;
      const overlap = i < strips - 1 ? 1.4 : 0;
      ctx.drawImage(img, 0, sy, img.width, sh + (i < strips - 1 ? 1.5 : 0), bx + dx, dy, bw, dh + overlap);
    }
  }

  class PetRig {
    constructor() {
      this.rigs = {};       // id -> { manifest, images }
      this.loadStates = { ziye: "unloaded", baijing: "unloaded" };
      this._pending = {};
      this.loaded = false;
      this.t = 0;
      this._accum = 0;
      this._sleepAccum = 0;

      // 3-mode gaze state (mouse / wander / rest) with minimum fixation hold & smooth release
      this.gazeTargetX = 0;
      this.gazeTargetY = 0;
      this.gazeHoldTimer = 0;
      this.wanderNextAt = 4.0;
      this.wanderX = 0;
      this.wanderY = 0;
      this.headLookX = 0;
      this.headLookY = 0;
      this.eyeLookX = 0;
      this.eyeLookY = 0;

      // Natural idle micro-motions
      this.weightShiftX = 0;
      this.behaviorTilt = 0;
      this.zoneOutAmt = 0;

      // Blink state (2.8 - 6.2 s randomized + occasional double-blink with long cooldown)
      this.blink = 0;
      this.blinkPhase = "open";
      this.blinkTimer = 2.8 + Math.random() * 3.4;
      this.blinkClock = 0;
      this.doubleBlinkQueued = false;
      this.doubleBlinkCooldown = 25;

      // Smooth pose & expression weights (0..1)
      this.happyAmt = 0;
      this.surprisedAmt = 0;
      this.drowsyAmt = 0;
      this.shyAmt = 0;
      this.poutAmt = 0;
      this.danceAmt = 0;
      this.sitLinear = 0;   // eased via smoothstep -> sitAmt
      this.sitAmt = 0;
      this.sleepLinear = 0; // eased via smoothstep -> sleepAmt
      this.sleepAmt = 0;

      this.petTiltDir = 1;
      this.poutSide = 0;
      this.wakeTimer = 0;
      this.zzzClock = 0;
      this.danceNoteClock = 0;
      this.petHeartClock = 0;
      this.particlesEnabled = true;

      this.walkPhase = 0;
      this.dancePhase = 0;
      this.particles = [];

      this.springs = {
        hairBackL: new Spring(62, 6.8),
        hairBackR: new Spring(60, 6.6),
        veil:      new Spring(44, 5.6),
        hairSideL: new Spring(105, 9.0),
        hairSideR: new Spring(102, 8.8),
        skirt:     new Spring(72, 7.8),
        earringL:  new Spring(125, 6.0),
        earringR:  new Spring(120, 5.8),
        armL:      new Spring(95, 8.2),
        armR:      new Spring(95, 8.2),
        dragSwing: new Spring(85, 6.8),
        bounceY:   new Spring(220, 14.5),
        recoilX:   new Spring(240, 13.5),
      };
    }

    resetAccumulator() {
      this._accum = 0;
      this._sleepAccum = 0;
    }

    // Complete runtime state reset for character switching (never leaks old expressions, particles, timers, or springs)
    resetState(opts = {}) {
      this.personality = null; // re-supplied by the next update from the active character config
      const perched = Boolean(opts.perched);
      this._accum = 0;
      this._sleepAccum = 0;
      this.particles.length = 0;

      this.gazeTargetX = 0; this.gazeTargetY = 0;
      this.gazeHoldTimer = 0;
      this.wanderX = 0; this.wanderY = 0;
      this.wanderNextAt = this.t + 3.8 + Math.random() * 3.8;
      this.headLookX = 0; this.headLookY = 0;
      this.eyeLookX = 0; this.eyeLookY = 0;

      this.weightShiftX = 0;
      this.behaviorTilt = 0;
      this.zoneOutAmt = 0;

      this.blink = 0;
      this.blinkPhase = "open";
      this.blinkClock = 0;
      this.blinkTimer = 2.8 + Math.random() * 3.4;
      this.doubleBlinkQueued = false;
      this.doubleBlinkCooldown = 25;

      this.happyAmt = 0;
      this.surprisedAmt = 0;
      this.drowsyAmt = 0;
      this.shyAmt = 0;
      this.poutAmt = 0;
      this.danceAmt = 0;
      this.sitLinear = perched ? 1 : 0;
      this.sitAmt = perched ? 1 : 0;
      this.sleepLinear = 0;
      this.sleepAmt = 0;

      this.petTiltDir = 1;
      this.poutSide = 0;
      this.wakeTimer = 0;
      this.zzzClock = 0;
      this.danceNoteClock = 0;
      this.petHeartClock = 0;
      this.walkPhase = 0;
      this.dancePhase = 0;

      for (const s of Object.values(this.springs)) s.reset();
    }

    isReady(id) {
      return this.loadStates[id] === "ready" && Boolean(this.rigs[id]);
    }

    // Lazy per-character loader with cache & deduplicated in-flight promise
    async loadCharacter(id) {
      if (this.isReady(id)) return true;
      if (this._pending[id]) return this._pending[id];
      this.loadStates[id] = "loading";
      this._pending[id] = (async () => {
        try {
          const base = "assets/rig/" + id + "/";
          const resp = await fetch(base + "rig.json");
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          const manifest = await resp.json();
          const images = {};
          await Promise.all(
            Object.keys(manifest.boxes).map(
              (name) =>
                new Promise((resolve, reject) => {
                  const img = new Image();
                  img.onload = () => { images[name] = img; resolve(); };
                  img.onerror = () => reject(new Error("rig image failed: " + base + name + ".png"));
                  img.src = base + name + ".png";
                })
            )
          );
          this.rigs[id] = { manifest, images };
          this.loadStates[id] = "ready";
          this.loaded = true;
          console.log("RIG_CHAR_LOADED:" + id + ":" + Object.keys(images).length);
          return true;
        } catch (err) {
          this.loadStates[id] = "error";
          console.warn("Rig load failed for " + id + ":", err.message);
          return false;
        } finally {
          delete this._pending[id];
        }
      })();
      return this._pending[id];
    }

    hitZone(charId, canvasX, canvasY, canvasW, canvasH, mirrored) {
      const rig = this.rigs[charId];
      if (!rig || !rig.manifest.zones) return "body";
      const scale = (canvasH / 420) * 0.8;
      const offX = (canvasW - 512 * scale) * 0.5;
      const offY = (canvasH / 420) * 7.2;
      let rx = (canvasX - offX) / scale;
      const ry = (canvasY - offY) / scale;
      if (mirrored) rx = 512 - rx;

      const z = rig.manifest.zones;
      for (let i = 0; i < z.cheeks.length; i++) {
        const [cx, cy, r] = z.cheeks[i];
        if (Math.hypot(rx - cx, ry - cy) <= r + 4) return i === 0 ? "cheek_l" : "cheek_r";
      }
      const [hx0, hy0, hx1, hy1] = z.head;
      if (rx >= hx0 && rx <= hx1 && ry >= hy0 && ry <= hy1) return "head";
      return "body";
    }

    requestDoubleBlink() {
      if (this.blinkPhase === "open" && this.doubleBlinkCooldown <= 0) {
        this.doubleBlinkQueued = true;
        this.doubleBlinkCooldown = 38;
        this.blinkClock = this.blinkTimer;
      }
    }

    triggerHappyBurst(scale = 1.0) {
      this.springs.bounceY.impulse(-180 * scale);
      this.springs.hairBackL.impulse(-34 * scale);
      this.springs.hairBackR.impulse(34 * scale);
      this.springs.earringL.impulse(-26 * scale);
      this.springs.earringR.impulse(26 * scale);
      if (!this.particlesEnabled) return;
      const colors = ["#ff88b8", "#c28bff", "#ffd56b", "#ffa6d0"];
      const count = scale > 1.0 ? 7 : 5;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.particles.push({
          kind: i % 3 === 0 ? "star" : "heart",
          x: 256 + side * (62 + Math.random() * 48),
          y: 120 + Math.random() * 65,
          vx: side * (12 + Math.random() * 18),
          vy: -(28 + Math.random() * 24),
          life: 0, maxLife: 1.0 + Math.random() * 0.45,
          size: 8 + Math.random() * 5, col: colors[i % colors.length],
        });
      }
    }

    triggerPetPulse(dir = 1, scale = 1.0) {
      this.petTiltDir = dir >= 0 ? 1 : -1;
      this.springs.bounceY.impulse(42 * scale);
      this.springs.hairSideL.impulse(-14 * this.petTiltDir);
      this.springs.hairSideR.impulse(-14 * this.petTiltDir);
      this.springs.earringL.impulse(12 * this.petTiltDir);
      this.springs.earringR.impulse(12 * this.petTiltDir);
    }

    triggerCheekPoke(side = -1, scale = 1.0) {
      this.poutSide = side;
      this.springs.recoilX.impulse(-side * 160 * scale);
      this.springs.bounceY.impulse(-60 * scale);
      this.springs.hairBackL.impulse(-side * 24);
      this.springs.hairBackR.impulse(-side * 24);
    }

    triggerDanceStart() {
      this.dancePhase = 0;
      this.danceNoteClock = 0;
      this.springs.bounceY.impulse(-165);
      if (this.particlesEnabled) { this._spawnNote(); this._spawnNote(); }
    }

    triggerWakeStretch() {
      this.wakeTimer = 1.25;
      this.springs.bounceY.impulse(-72);
      this.springs.hairBackL.impulse(-16);
      this.springs.hairBackR.impulse(16);
    }

    triggerLandSquish() {
      this.springs.bounceY.impulse(140);
      this.springs.hairBackL.impulse(-38);
      this.springs.hairBackR.impulse(38);
      this.springs.skirt.impulse(26);
    }

    _spawnNote() {
      if (!this.particlesEnabled) return;
      const side = Math.random() < 0.5 ? -1 : 1;
      const cols = ["#ff88c2", "#b388ff", "#ffd166", "#80d8ff"];
      this.particles.push({
        kind: "note", text: Math.random() < 0.5 ? "♪" : "♫",
        x: 256 + side * (55 + Math.random() * 55), y: 95 + Math.random() * 55,
        vx: side * (16 + Math.random() * 16), vy: -(32 + Math.random() * 20),
        life: 0, maxLife: 1.25 + Math.random() * 0.4, size: 16 + Math.random() * 6,
        col: cols[Math.floor(Math.random() * cols.length)],
      });
    }

    _spawnZzz() {
      if (!this.particlesEnabled) return;
      this.particles.push({
        kind: "zzz", text: Math.random() < 0.5 ? "Z" : "z",
        x: 298 + Math.random() * 18, y: 122 + Math.random() * 12,
        vx: 13 + Math.random() * 7, vy: -(22 + Math.random() * 9),
        life: 0, maxLife: 2.3, size: 15 + Math.random() * 6, col: "#a88ee0",
      });
    }

    // Low-compute sleep physics: runs at 20Hz fixed step via accumulator, skipping gaze/blink/expressions/10 unused springs
    updateSleep(rawDt, opts) {
      const clamped = Math.max(0, Math.min(0.25, rawDt || 0));
      this._sleepAccum += clamped;
      let steps = 0;
      while (this._sleepAccum >= SLEEP_DT && steps < 4) {
        this._stepSleepFixed(SLEEP_DT, opts);
        this._sleepAccum -= SLEEP_DT;
        steps++;
      }
      if (this._sleepAccum > SLEEP_DT * 3) this._sleepAccum = 0;
    }

    _stepSleepFixed(dt, opts) {
      this.t += dt;
      this.particlesEnabled = opts.particlesEnabled !== false;
      this.sleepLinear = 1;
      this.sleepAmt = 1;
      this.blink = 1;
      this.happyAmt = 0; this.surprisedAmt = 0; this.shyAmt = 0; this.poutAmt = 0; this.danceAmt = 0;

      // Only step the 3 soft sleep-breeze springs (hairBackL/R + veil) — stable at 1/20s with zero jitter
      const breeze = (Math.sin(this.t * 1.15) * 2.1 + Math.sin(this.t * 2.1) * 0.75) * 0.32;
      this.springs.hairBackL.step(breeze, dt);
      this.springs.hairBackR.step(breeze * 0.92, dt);
      this.springs.veil.step(breeze * 1.15, dt);

      // Gentle Zzz particles with exact lifetime
      this.zzzClock += dt;
      if (this.zzzClock >= 1.35) { this.zzzClock = 0; this._spawnZzz(); }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "zzz") p.x += Math.sin(p.life * 3.2) * 9 * dt;
        else p.vy *= Math.exp(-1.1 * dt);
        if (p.life >= p.maxLife) this.particles.splice(i, 1);
      }
    }

    // Fixed-timestep accumulator wrapper (safe across pause/resume, long frames, dt spikes)
    update(rawDt, opts) {
      const clamped = Math.max(0, Math.min(0.1, rawDt || 0));
      this._accum += clamped;
      let steps = 0;
      while (this._accum >= FIXED_DT && steps < 5) {
        this._stepFixed(FIXED_DT, opts);
        this._accum -= FIXED_DT;
        steps++;
      }
      if (this._accum > FIXED_DT * 3) this._accum = 0;
    }

    _stepFixed(dt, opts) {
      this.t += dt;
      this.particlesEnabled = opts.particlesEnabled !== false;
      const loco = opts.locomotion || "idle";
      const ov = opts.overlay || "none";
      const ovW = opts.overlayWeight || 0;
      const facing = opts.facing || 1;
      const vx = opts.vx || 0;
      const vy = opts.vy || 0;
      const behavior = opts.behavior || "calm";
      const bMeta = opts.behaviorMeta || {};
      // Personality (v2.3): multipliers from characters-config.js, passed in by renderer; defaults = v2.2.3 behaviour
      const pers = opts.personality || null;
      if (pers) this.personality = pers;
      const pGaze = (pers && pers.gaze) || {};
      const pMotion = (pers && pers.motion) || {};
      const gazeSpeed = pGaze.speed || 1;
      const eyeAmp = pMotion.eye || 1;
      const headAmp = pMotion.head || 1;

      if (this.wakeTimer > 0) this.wakeTimer = Math.max(0, this.wakeTimer - dt);
      if (this.doubleBlinkCooldown > 0) this.doubleBlinkCooldown = Math.max(0, this.doubleBlinkCooldown - dt);

      // ---- 1. 3-Mode Gaze Tracking (mouse / wander / rest) ----
      const gazeMode = loco === "sleep" ? "rest" : (opts.gazeMode || "mouse");
      let desiredX = 0, desiredY = 0;

      if (gazeMode === "rest") {
        desiredX = 0;
        desiredY = loco === "sleep" ? 0.25 : 0.05;
      } else if (behavior === "look_edge" && typeof bMeta.dirX === "number") {
        desiredX = bMeta.dirX;
        desiredY = bMeta.dirY || 0;
      } else if (gazeMode === "mouse" && opts.cursorFresh) {
        // Mouse attention: mirror X when walking left
        const rx = loco === "walk" && facing === -1 ? -opts.lookX : opts.lookX;
        const mg = pGaze.mouseGain || 1;
        desiredX = Math.max(-1, Math.min(1, (rx || 0) * mg));
        desiredY = Math.max(-1, Math.min(1, (opts.lookY || 0) * mg));
        this.gazeHoldTimer = 1.05; // minimum hold before drifting back after mouse leaves
      } else {
        // Autonomous calm gaze wander with long fixation hold times (never darts back and forth)
        if (this.gazeHoldTimer > 0) {
          this.gazeHoldTimer -= dt;
          desiredX = this.gazeTargetX * 0.992;
          desiredY = this.gazeTargetY * 0.992;
        } else {
          if (this.t >= this.wanderNextAt) {
            const hold = pGaze.hold || [3.8, 8.0];
            this.wanderNextAt = this.t + hold[0] + Math.random() * Math.max(0, hold[1] - hold[0]);
            const centerChance = pGaze.centerChance !== undefined ? pGaze.centerChance : 0.5;
            const range = pGaze.range || 1;
            if (Math.random() < centerChance) {
              this.wanderX = 0; this.wanderY = 0;
            } else {
              this.wanderX = (Math.random() - 0.5) * 0.78 * range;
              this.wanderY = (Math.random() - 0.5) * 0.38 * range;
            }
          }
          desiredX = this.wanderX;
          desiredY = this.wanderY;
        }
      }

      // Eyes respond faster & wider; head responds slower & smaller amplitude
      const kTarget = 1 - Math.exp(-4.6 * gazeSpeed * dt);
      this.gazeTargetX += (desiredX - this.gazeTargetX) * kTarget;
      this.gazeTargetY += (desiredY - this.gazeTargetY) * kTarget;

      const kEye = 1 - Math.exp(-13.5 * gazeSpeed * dt);
      const kHead = 1 - Math.exp(-3.2 * gazeSpeed * dt);
      this.eyeLookX += (this.gazeTargetX * eyeAmp - this.eyeLookX) * kEye;
      this.eyeLookY += (this.gazeTargetY * eyeAmp - this.eyeLookY) * kEye;
      this.headLookX += (this.gazeTargetX * 0.72 * headAmp - this.headLookX) * kHead;
      this.headLookY += (this.gazeTargetY * 0.68 * headAmp - this.headLookY) * kHead;

      // ---- 2. Orthogonal Locomotion + Overlay smooth blending with safe clamped end states ----
      const sitStep = (loco === "sit" ? 1 : -1) * dt * 2.1; // ~0.48s smooth sit-down / stand-up
      this.sitLinear = Math.max(0, Math.min(1, this.sitLinear + sitStep));
      this.sitAmt = smoothstep(this.sitLinear);

      const sleepStep = (loco === "sleep" ? 1 : -2.6) * dt * 0.72; // ~1.4s peaceful settle, ~0.55s wake
      this.sleepLinear = Math.max(0, Math.min(1, this.sleepLinear + sleepStep));
      this.sleepAmt = smoothstep(this.sleepLinear);

      // Consume per-overlay crossfade weights (Enter/Loop/Exit/Blend) when provided; fallback to legacy single-overlay
      const ow = opts.overlayWeights;
      const tHappy = ow ? Math.max(ow.happy || 0, ow.dance || 0) : ((ov === "happy" || ov === "dance") ? ovW : 0);
      const tSurp  = ow ? (ow.surprised || 0) : (ov === "surprised" ? ovW : 0);
      const tShy   = ow ? Math.max(ow.shy || 0, ow.petting || 0) : ((ov === "shy" || ov === "petting") ? ovW : 0);
      const tPout  = ow ? (ow.pout || 0) : (ov === "pout" ? ovW : 0);
      const tDance = ow ? (ow.dance || 0) : (ov === "dance" ? ovW : 0);

      const kExpr = 1 - Math.exp(-16 * dt);
      this.happyAmt = clamp01(this.happyAmt + (tHappy - this.happyAmt) * kExpr);
      this.surprisedAmt = clamp01(this.surprisedAmt + (tSurp - this.surprisedAmt) * kExpr);
      this.shyAmt = clamp01(this.shyAmt + (tShy - this.shyAmt) * kExpr);
      this.poutAmt = clamp01(this.poutAmt + (tPout - this.poutAmt) * kExpr);
      this.danceAmt = clamp01(this.danceAmt + (tDance - this.danceAmt) * kExpr);

      const drowsyGoal = (opts.drowsy || behavior === "short_doze") && loco !== "sleep" ? 1 : 0;
      this.drowsyAmt = clamp01(this.drowsyAmt + (drowsyGoal - this.drowsyAmt) * (1 - Math.exp(-3.2 * dt)));
      this.zoneOutAmt = clamp01(this.zoneOutAmt + ((behavior === "zone_out" ? 1 : 0) - this.zoneOutAmt) * (1 - Math.exp(-2.5 * dt)));

      const tiltGoal = behavior === "head_tilt" ? (bMeta.tilt || 0.045) : 0;
      this.behaviorTilt += (tiltGoal - this.behaviorTilt) * (1 - Math.exp(-3.5 * dt));

      // Subtle low-frequency standing weight shift
      const swayAmp = pMotion.sway || 1;
      const shiftGoal = loco === "idle" && ov === "none" ? (Math.sin(this.t * 0.34) * 1.9 + Math.sin(this.t * 0.16) * 0.9) * swayAmp : 0;
      this.weightShiftX += (shiftGoal - this.weightShiftX) * (1 - Math.exp(-1.8 * dt));

      // ---- 3. Randomized natural blink (2.8 - 6.2s + occasional double blink with long cooldown) ----
      if (this.sleepAmt > 0.35) {
        this.blink = Math.min(1, 0.35 + this.sleepAmt * 0.72);
      } else if (this.surprisedAmt > 0.5 || this.happyAmt > 0.5 || this.shyAmt > 0.5) {
        this.blink = 0;
      } else if (this.poutAmt > 0.4) {
        this.blink = 0.26 * this.poutAmt;
      } else {
        this.blinkClock += dt;
        const baseBlink = this.drowsyAmt * 0.56 + this.zoneOutAmt * 0.14;
        if (this.blinkPhase === "open") {
          this.blink = baseBlink;
          if (this.blinkClock >= this.blinkTimer) { this.blinkPhase = "closing"; this.blinkClock = 0; }
        } else if (this.blinkPhase === "closing") {
          const p = Math.min(1, this.blinkClock / 0.075);
          this.blink = Math.max(baseBlink, p);
          if (p >= 1) { this.blinkPhase = "hold"; this.blinkClock = 0; }
        } else if (this.blinkPhase === "hold") {
          this.blink = 1;
          if (this.blinkClock >= 0.04) { this.blinkPhase = "opening"; this.blinkClock = 0; }
        } else if (this.blinkPhase === "opening") {
          const p = Math.min(1, this.blinkClock / 0.115);
          this.blink = Math.max(baseBlink, 1 - p);
          if (p >= 1) {
            this.blinkPhase = "open";
            this.blinkClock = 0;
            if (this.doubleBlinkQueued) {
              this.doubleBlinkQueued = false;
              this.blinkTimer = 0.15;
            } else {
              if (this.doubleBlinkCooldown <= 0 && Math.random() < 0.14) {
                this.doubleBlinkQueued = true;
                this.doubleBlinkCooldown = 38;
              }
              this.blinkTimer = 2.8 + Math.random() * 3.4;
            }
          }
        }
      }

      // ---- 4. Walk, Dance & Particles ----
      if (loco === "walk") {
        this.walkPhase += dt * 7.6;
      } else {
        this.walkPhase += (Math.round(this.walkPhase / Math.PI) * Math.PI - this.walkPhase) * Math.min(1, dt * 8);
      }

      if (this.danceAmt > 0.15) {
        this.dancePhase += dt * 5.2;
        this.danceNoteClock += dt;
        if (this.danceNoteClock >= 0.45) { this.danceNoteClock = 0; this._spawnNote(); }
      }

      if ((ov === "petting" || ov === "shy") && this.shyAmt > 0.35 && this.particlesEnabled) {
        this.petHeartClock += dt;
        if (this.petHeartClock >= 0.55) {
          this.petHeartClock = 0;
          const side = Math.random() < 0.5 ? -1 : 1;
          this.particles.push({
            kind: "heart", x: 256 + side * (55 + Math.random() * 40), y: 105 + Math.random() * 35,
            vx: side * (8 + Math.random() * 10), vy: -(22 + Math.random() * 14),
            life: 0, maxLife: 1.1, size: 7 + Math.random() * 3.5, col: Math.random() < 0.5 ? "#ff88b8" : "#ffa8d2",
          });
        }
      }

      if (loco === "sleep" && this.sleepAmt > 0.72) {
        this.zzzClock += dt;
        if (this.zzzClock >= 1.35) { this.zzzClock = 0; this._spawnZzz(); }
      }

      // ---- 5. Restrained low-amplitude secondary spring physics ----
      const calmFactor = loco === "sleep" ? 0.32 : (loco === "idle" || loco === "sit" ? 0.50 : 1.0);
      const breeze = (Math.sin(this.t * 1.15) * 2.1 + Math.sin(this.t * 2.1) * 0.75) * calmFactor;
      const effVx = loco === "walk" && facing === -1 ? -vx : vx;
      const dragForce = Math.max(-22, Math.min(22, -effVx * 0.055));
      const danceWave = this.danceAmt * Math.sin(this.dancePhase) * 11.0;
      const vLift = Math.max(-14, Math.min(14, vy * 0.03));

      this.springs.hairBackL.step(breeze + dragForce + danceWave - this.headLookX * 4.0 + vLift * 0.45, dt);
      this.springs.hairBackR.step(breeze * 0.92 + dragForce + danceWave - this.headLookX * 4.0 - vLift * 0.45, dt);
      this.springs.veil.step(breeze * 1.2 + dragForce * 1.15 + danceWave * 1.05 - this.headLookX * 4.5, dt);
      this.springs.hairSideL.step(breeze * 0.4 + dragForce * 0.45 + danceWave * 0.45 - this.headLookX * 2.2, dt);
      this.springs.hairSideR.step(breeze * 0.4 + dragForce * 0.45 + danceWave * 0.45 - this.headLookX * 2.2, dt);
      this.springs.skirt.step(breeze * 0.45 + dragForce * 0.7 + danceWave * 0.85 + (loco === "walk" ? Math.sin(this.walkPhase) * 3.2 : 0), dt);
      this.springs.earringL.step(breeze * 0.4 + dragForce * 0.6 + danceWave * 0.65 - this.headLookX * 2.6, dt);
      this.springs.earringR.step(breeze * 0.4 + dragForce * 0.6 + danceWave * 0.65 - this.headLookX * 2.6, dt);

      const wakeArmLift = this.wakeTimer > 0.35 ? -Math.sin(((this.wakeTimer - 0.35) / 0.9) * Math.PI) * 14 : 0;
      const danceArm = this.danceAmt * Math.sin(this.dancePhase * 2) * 12.5;
      this.springs.armL.step((loco === "walk" ? Math.sin(this.walkPhase) * 6.8 : 0) + dragForce * 0.28 + danceArm + wakeArmLift, dt);
      this.springs.armR.step((loco === "walk" ? -Math.sin(this.walkPhase) * 6.8 : 0) + dragForce * 0.28 - danceArm - wakeArmLift, dt);
      this.springs.dragSwing.step(loco === "drag" ? Math.max(-18, Math.min(18, -effVx * 0.045)) : 0, dt);
      this.springs.bounceY.step(0, dt);
      this.springs.recoilX.step(0, dt);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "zzz") p.x += Math.sin(p.life * 3.2) * 9 * dt;
        else p.vy *= Math.exp(-1.1 * dt);
        if (p.life >= p.maxLife) this.particles.splice(i, 1);
      }
    }

    _pickMouth(talking) {
      if (this.wakeTimer > 0.35 && this.wakeTimer < 1.05) return "mouth_yawn";
      if (this.sleepAmt > 0.5) return Math.sin(this.t * 1.1) > 0.82 ? "mouth_small" : "mouth_neutral";
      if (this.poutAmt > 0.35) return "mouth_pout";
      if (this.surprisedAmt > 0.45) return "mouth_surprised";
      if (this.shyAmt > 0.45) return talking ? "mouth_small" : "mouth_neutral";
      if (this.happyAmt > 0.45) return "mouth_smile";
      if (!talking) return "mouth_neutral";
      const env = Math.sin(this.t * 13.5) * 0.55 + Math.sin(this.t * 21.7 + 1.1) * 0.3 + Math.sin(this.t * 5.2) * 0.25;
      const pause = Math.sin(this.t * 3.1) > -0.65;
      if (!pause || env < -0.18) return "mouth_neutral";
      if (env < 0.28) return "mouth_small";
      return "mouth_open";
    }

    _drawLayer(ctx, rig, name, dx = 0, dy = 0) {
      const img = rig.images[name]; const box = rig.manifest.boxes[name];
      if (img && box) ctx.drawImage(img, box[0] + dx, box[1] + dy, box[2], box[3]);
    }
    _drawRotated(ctx, rig, name, pivot, angleRad, dx = 0, dy = 0) {
      const img = rig.images[name]; const box = rig.manifest.boxes[name];
      if (!img || !box) return;
      ctx.save(); ctx.translate(pivot[0] + dx, pivot[1] + dy); ctx.rotate(angleRad);
      ctx.drawImage(img, box[0] - pivot[0], box[1] - pivot[1], box[2], box[3]); ctx.restore();
    }
    _drawBent(ctx, rig, name, pivot, bendPx, rotRad, dx = 0, dy = 0, strips = 10) {
      const img = rig.images[name]; const box = rig.manifest.boxes[name];
      if (img && box) drawBentStrip(ctx, img, box[0] + dx, box[1] + dy, box[2], box[3], pivot[1] + dy, bendPx, rotRad, strips);
    }

    _drawEye(ctx, rig, side, eyeCfg, dx, dy) {
      const irisName = side === "left" ? "eye_l_iris" : "eye_r_iris";
      const lidName = side === "left" ? "eye_l_lid" : "eye_r_lid";
      const irisImg = rig.images[irisName]; const irisBox = rig.manifest.boxes[irisName];
      const isHappyArc = this.happyAmt > 0.55 || this.shyAmt > 0.55;
      const isSleepClosed = this.sleepAmt > 0.65;

      ctx.save();
      ctx.beginPath();
      eyeCfg.socket.forEach((pt, idx) => { if (idx === 0) ctx.moveTo(pt[0] + dx, pt[1] + dy); else ctx.lineTo(pt[0] + dx, pt[1] + dy); });
      ctx.closePath(); ctx.clip();
      if (!isHappyArc && !isSleepClosed) {
        if (irisImg && irisBox) {
          const ix = this.eyeLookX * eyeCfg.maxX + (this.poutAmt > 0.3 ? -this.poutSide * 1.8 : 0);
          const iy = this.eyeLookY * eyeCfg.maxY;
          const sc = 1 - this.surprisedAmt * 0.08;
          ctx.save(); ctx.translate(eyeCfg.center[0] + dx + ix, eyeCfg.center[1] + dy + iy); ctx.scale(sc, sc);
          ctx.drawImage(irisImg, irisBox[0] - eyeCfg.center[0], irisBox[1] - eyeCfg.center[1], irisBox[2], irisBox[3]); ctx.restore();
        }
        if (this.blink > 0.02) {
          const h = (eyeCfg.lidBotY - eyeCfg.lidTopY + 3) * this.blink;
          ctx.fillStyle = eyeCfg.skinCol;
          ctx.fillRect(eyeCfg.lidX0 - 6 + dx, eyeCfg.lidTopY - 6 + dy, (eyeCfg.lidX1 - eyeCfg.lidX0) + 12, h + 6);
        }
      }
      ctx.restore();

      const x0 = eyeCfg.lidX0 + 3 + dx, x1 = eyeCfg.lidX1 - 2 + dx;
      const xm = (x0 + x1) * 0.5, ym = (eyeCfg.lidTopY + eyeCfg.lidBotY) * 0.50 + dy;
      if (isSleepClosed) {
        ctx.save(); ctx.fillStyle = eyeCfg.skinCol;
        ctx.beginPath(); ctx.ellipse(xm, ym - 1.0, (x1 - x0) * 0.62, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.72, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = eyeCfg.lashCol; ctx.lineWidth = 3.0; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(x0, ym + 0.5); ctx.quadraticCurveTo(xm, ym + 6.5, x1, ym + 0.5); ctx.stroke(); ctx.restore();
      } else if (isHappyArc) {
        ctx.save(); ctx.fillStyle = eyeCfg.skinCol;
        ctx.beginPath(); ctx.ellipse(xm, ym - 1.0, (x1 - x0) * 0.62, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.72, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = eyeCfg.lashCol; ctx.lineWidth = 3.3; ctx.lineCap = "round";
        ctx.beginPath();
        if (this.shyAmt > 0.55) { ctx.moveTo(x0 + 1, ym + 3.0); ctx.quadraticCurveTo(xm, ym - 4.8, x1 - 1, ym + 3.0); }
        else { ctx.moveTo(x0, ym + 4.0); ctx.quadraticCurveTo(xm, ym - 7.5, x1, ym + 4.0); }
        ctx.stroke(); ctx.restore();
      } else {
        const lidAlpha = Math.max(0, 1 - Math.max(0, this.blink - 0.35) * 1.6);
        if (lidAlpha > 0.01) { ctx.save(); ctx.globalAlpha = lidAlpha; this._drawLayer(ctx, rig, lidName, dx, dy + this.blink * 3.5); ctx.restore(); }
        if (this.blink > 0.65) {
          ctx.save(); ctx.globalAlpha = Math.min(1, (this.blink - 0.65) * 3.0); ctx.fillStyle = eyeCfg.skinCol;
          ctx.beginPath(); ctx.ellipse(xm, ym - 1.5, (eyeCfg.lidX1 - eyeCfg.lidX0) * 0.56, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.66, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
        if (this.blink > 0.12) {
          const yEdge = eyeCfg.lidTopY + (eyeCfg.lidBotY - eyeCfg.lidTopY) * this.blink + dy;
          ctx.save(); ctx.strokeStyle = eyeCfg.lashCol; ctx.lineWidth = 2.6 + this.blink * 0.8; ctx.lineCap = "round";
          ctx.globalAlpha = Math.min(1, this.blink * 1.5);
          ctx.beginPath(); const curve = -4.5 * (1 - this.blink) + 2.6 * this.blink;
          ctx.moveTo(x0 - 2, yEdge - 1.2); ctx.quadraticCurveTo(xm, yEdge + curve, x1 + 1, yEdge - 0.8); ctx.stroke(); ctx.restore();
        }
      }
    }

    _drawPuffedCheeks(ctx, rig, dx, dy) {
      if (this.poutAmt < 0.05 || !rig.manifest.zones) return;
      const z = rig.manifest.zones;
      ctx.save(); ctx.globalAlpha = Math.min(1, this.poutAmt);
      for (let i = 0; i < z.cheeks.length; i++) {
        const [cx, cy] = z.cheeks[i];
        const swell = ((i === 0 && this.poutSide <= 0) || (i === 1 && this.poutSide >= 0)) ? 1.15 : 0.92;
        const px = cx + dx + (i === 0 ? -3.5 : 3.5) * this.poutAmt, py = cy + dy + 2.0 * this.poutAmt;
        ctx.fillStyle = z.skinCol; ctx.beginPath(); ctx.ellipse(px, py, 12.5 * swell, 9.5 * swell, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255, 146, 168, 0.34)"; ctx.beginPath(); ctx.ellipse(px, py, 10.5 * swell, 7.5 * swell, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = z.cheekLineCol; ctx.lineWidth = 1.9; ctx.lineCap = "round"; ctx.beginPath();
        if (i === 0) ctx.arc(px - 1, py + 1, 9.5 * swell, Math.PI * 0.65, Math.PI * 1.28);
        else ctx.arc(px + 1, py + 1, 9.5 * swell, -Math.PI * 0.28, Math.PI * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawShyLines(ctx, rig, dx, dy) {
      if (this.shyAmt < 0.2 || !rig.manifest.zones) return;
      const z = rig.manifest.zones;
      ctx.save(); ctx.globalAlpha = Math.min(0.82, (this.shyAmt - 0.15) * 1.1);
      ctx.strokeStyle = "#f07c9c"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
      for (const [cx, cy] of z.cheeks) {
        for (let k = -1; k <= 1; k++) {
          const sx = cx + dx + k * 5.2, sy = cy + dy + 1.5;
          ctx.beginPath(); ctx.moveTo(sx + 2.0, sy - 3.5); ctx.lineTo(sx - 2.0, sy + 3.5); ctx.stroke();
        }
      }
      ctx.restore();
    }

    _drawParticles(ctx) {
      if (!this.particlesEnabled && this.particles.length === 0) return;
      for (const p of this.particles) {
        const a = 1 - p.life / p.maxLife;
        ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a * 1.25)); ctx.fillStyle = p.col; ctx.translate(p.x, p.y);
        if (p.kind === "zzz" || p.kind === "note") {
          const sc = p.kind === "zzz" ? (0.7 + 0.55 * (p.life / p.maxLife)) : (0.85 + 0.25 * Math.sin(p.life * 6));
          ctx.scale(sc, sc); ctx.font = "bold " + Math.round(p.size) + "px 'Microsoft YaHei', sans-serif";
          ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = 2.6;
          ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.strokeText(p.text, 0, 0); ctx.fillText(p.text, 0, 0);
        } else if (p.kind === "heart") {
          const s = p.size * (0.75 + 0.35 * Math.sin(p.life * 5));
          ctx.beginPath(); ctx.moveTo(0, s * 0.35);
          ctx.bezierCurveTo(-s, -s * 0.45, -s * 0.55, -s * 1.15, 0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.55, -s * 1.15, s, -s * 0.45, 0, s * 0.35); ctx.fill();
        } else {
          const s = p.size * (0.75 + 0.35 * Math.sin(p.life * 5));
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const ang = (k * Math.PI) / 4, r = k % 2 === 0 ? s * 0.85 : s * 0.25;
            if (k === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r); else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
          }
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
    }

    render(ctx, width, height, charId, opts) {
      const rig = this.rigs[charId];
      if (!rig) return;
      const m = rig.manifest; const P = m.pivots;
      const loco = opts.locomotion || "idle";
      const facing = opts.facing || 1;
      const talking = Boolean(opts.talking);

      const scale = (height / 420) * 0.8;
      const offX = (width - 512 * scale) * 0.5;
      const offY = (height / 420) * 7.2;

      const breathSpeed = this.sleepAmt > 0.4 ? 1.1 : (this.zoneOutAmt > 0.4 || this.drowsyAmt > 0.3 ? 1.55 : 2.1);
      const breath = Math.sin(this.t * breathSpeed);
      const wakeStretch = this.wakeTimer > 0.2 ? Math.sin(((this.wakeTimer - 0.2) / 1.05) * Math.PI) * 0.036 : 0;
      const breathScaleY = 1 + breath * (this.sleepAmt > 0.4 ? 0.016 : 0.010) + wakeStretch;
      const breathScaleX = 1 - breath * 0.0035 + this.sleepAmt * 0.045 + this.sitAmt * 0.038;
      const breathLift = -breath * (this.sleepAmt > 0.4 ? 2.2 : 1.6) - wakeStretch * 45;

      const walkBob = loco === "walk" ? -Math.abs(Math.sin(this.walkPhase)) * 5.0 : 0;
      // Normalize per-channel overlay authority (<= 1.0) so crossfading overlays never fight over bodyTilt or headRot
      const bodyRawDance = this.danceAmt * OVERLAY_CHANNELS.dance.bodyTilt;
      const bodyRawSurp  = this.surprisedAmt * OVERLAY_CHANNELS.surprised.bodyTilt;
      const bodyScale = (bodyRawDance + bodyRawSurp) > 1 ? 1 / (bodyRawDance + bodyRawSurp) : 1;
      const danceBodyW = bodyRawDance * bodyScale;

      const danceBob = -danceBodyW * Math.abs(Math.sin(this.dancePhase * 2)) * 10.5;
      const danceSway = danceBodyW * Math.sin(this.dancePhase) * 0.065;
      const sitSettle = this.sitAmt * 11.5;
      const sleepSettle = this.sleepAmt * 22.0;

      const walkLean = loco === "walk" ? 0.036 : 0;
      const dragRot = this.springs.dragSwing.x * 0.014;
      const bounceY = this.springs.bounceY.x * 0.12;
      const recoilX = this.springs.recoilX.x * 0.09;
      const shiftRot = this.weightShiftX * 0.0035;

      let legSwingL = 0, legSwingR = 0, legLiftL = 0, legLiftR = 0;
      if (loco === "walk") {
        legSwingL = Math.sin(this.walkPhase) * 0.14; legSwingR = -Math.sin(this.walkPhase) * 0.14;
        legLiftL = Math.max(0, -Math.sin(this.walkPhase)) * -3.5; legLiftR = Math.max(0, Math.sin(this.walkPhase)) * -3.5;
      } else if (this.sitAmt > 0.02) {
        legSwingL = this.sitAmt * (0.14 + Math.sin(this.t * 2.3) * 0.13);
        legSwingR = this.sitAmt * (-0.08 + Math.sin(this.t * 2.3 + 1.3) * 0.13);
        legLiftL = this.sitAmt * 4.0; legLiftR = this.sitAmt * 4.0;
      } else if (this.danceAmt > 0.05) {
        legSwingL = this.danceAmt * Math.sin(this.dancePhase * 2) * 0.12;
        legSwingR = -this.danceAmt * Math.sin(this.dancePhase * 2) * 0.12;
      } else if (loco === "drag") {
        legSwingL = Math.sin(this.t * 5.2) * 0.075; legSwingR = -Math.sin(this.t * 5.2 + 0.6) * 0.075;
      }

      const idleHeadTilt = Math.sin(this.t * 0.95) * (this.sleepAmt > 0.5 ? 0.006 : 0.012);
      const talkNod = talking && this.sleepAmt < 0.3 ? Math.sin(this.t * 6.2) * 1.2 : 0;
      // Normalize headRot channel across active overlays so shy/pout/happy/dance never fight at full weight
      const hShy   = this.shyAmt * OVERLAY_CHANNELS.shy.headRot;
      const hPout  = this.poutAmt * OVERLAY_CHANNELS.pout.headRot;
      const hHappy = this.happyAmt * (1 - this.danceAmt) * OVERLAY_CHANNELS.happy.headRot;
      const hDance = this.danceAmt * OVERLAY_CHANNELS.dance.headRot;
      const hSurp  = this.surprisedAmt * OVERLAY_CHANNELS.surprised.headRot;
      const hSum = hShy + hPout + hHappy + hDance + hSurp;
      const hScale = hSum > 1 ? 1 / hSum : 1;

      const shyPers = (this.personality && this.personality.feedback && this.personality.feedback.shy) || 1;
      const shyTilt = (this.shyAmt * hScale) * 0.095 * Math.min(1.35, shyPers) * this.petTiltDir;
      const poutTilt = (this.poutAmt * hScale) * -0.06 * (this.poutSide || 1);
      const sleepHeadTilt = this.sleepAmt * (0.135 + breath * 0.02);
      const drowsyNod = this.drowsyAmt * 0.05;
      const headAngle =
        this.headLookX * 0.068 * (1 - this.sleepAmt) +
        idleHeadTilt + this.behaviorTilt + drowsyNod + shyTilt + poutTilt + sleepHeadTilt +
        (this.happyAmt * (1 - this.danceAmt) * hScale) * Math.sin(this.t * 11) * 0.03 +
        (this.danceAmt * hScale) * Math.sin(this.dancePhase) * 0.08;

      const hx = this.headLookX * (1 - this.sleepAmt);
      const hy = this.headLookY * (1 - this.sleepAmt);

      ctx.save();
      ctx.translate(offX, offY);
      ctx.scale(scale, scale);
      if (loco === "walk" && facing === -1) { ctx.translate(512, 0); ctx.scale(-1, 1); }

      ctx.save();
      ctx.translate(P.body[0] + this.weightShiftX + recoilX * 0.45, P.body[1] + walkBob + danceBob + bounceY + sitSettle + sleepSettle);
      ctx.rotate(walkLean + dragRot + danceSway + shiftRot);
      ctx.translate(-P.body[0], -P.body[1]);

      // 1. Back veil & back hair
      const backDx = -hx * 3.6, backDy = breathLift * 0.85 - hy * 1.8;
      if (charId === "ziye") this._drawBent(ctx, rig, "veil_back", P.veil_back, this.springs.veil.x * 1.35, dragRot * 0.6, backDx, backDy, 10);
      this._drawBent(ctx, rig, "hair_back_l", P.hair_back_l, this.springs.hairBackL.x * 1.4, dragRot * 0.5, backDx, backDy, 11);
      this._drawBent(ctx, rig, "hair_back_r", P.hair_back_r, this.springs.hairBackR.x * 1.4, dragRot * 0.5, backDx, backDy, 11);

      // 2. Legs
      const legTuckY = -this.sleepAmt * 18.0;
      this._drawRotated(ctx, rig, "leg_l", P.leg_l, legSwingL - this.sleepAmt * 0.08, 0, legLiftL + legTuckY);
      this._drawRotated(ctx, rig, "leg_r", P.leg_r, legSwingR + this.sleepAmt * 0.08, 0, legLiftR + legTuckY);

      // 3. Torso / Dress / Arms
      ctx.save(); ctx.translate(P.body[0], P.body[1]); ctx.scale(breathScaleX, breathScaleY); ctx.translate(-P.body[0], -P.body[1]);
      if (charId === "ziye") {
        this._drawRotated(ctx, rig, "arm_r", P.arm_r, this.springs.armR.x * 0.018, 0, 0);
        this._drawBent(ctx, rig, "body_dress", [P.body[0], 295], this.springs.skirt.x * 0.85, 0, 0, 0, 10);
        this._drawRotated(ctx, rig, "arm_l", P.arm_l, this.springs.armL.x * 0.018, 0, 0);
      } else {
        this._drawBent(ctx, rig, "body_dress", [P.body[0], 315], this.springs.skirt.x * 0.85, 0, 0, 0, 10);
        const bqDance = this.danceAmt * Math.sin(this.dancePhase * 2) * 0.065;
        this._drawRotated(ctx, rig, "bouquet_arms", P.bouquet_arms, Math.sin(this.t * 1.6) * 0.01 + bqDance + this.springs.skirt.x * 0.004, 0, breathLift * 0.45);
      }
      this._drawLayer(ctx, rig, "neck", 0, breathLift * 0.35);
      ctx.restore();

      // 4. Head group
      const sleepHeadDrop = this.sleepAmt * (7.5 + breath * 1.4);
      ctx.save();
      ctx.translate(P.head[0] + hx * 2.2 + recoilX * 0.6, P.head[1] + breathLift + talkNod + hy * 1.6 + sleepHeadDrop);
      ctx.rotate(headAngle);
      ctx.translate(-P.head[0], -P.head[1]);

      const faceDx = hx * 1.6, faceDy = hy * 1.1;
      this._drawLayer(ctx, rig, "head_base", faceDx, faceDy);

      const featDx = hx * 3.1, featDy = hy * 1.9;
      this._drawEye(ctx, rig, "left", m.eyes.left, featDx, featDy);
      this._drawEye(ctx, rig, "right", m.eyes.right, featDx, featDy);

      const blushAlpha = Math.min(1, 0.16 + this.happyAmt * 0.72 + this.shyAmt * 0.84 + this.poutAmt * 0.38);
      if (blushAlpha > 0.02) { ctx.save(); ctx.globalAlpha = blushAlpha; this._drawLayer(ctx, rig, "blush", featDx, featDy); ctx.restore(); }
      this._drawShyLines(ctx, rig, featDx, featDy);
      this._drawPuffedCheeks(ctx, rig, featDx, featDy);
      this._drawLayer(ctx, rig, this._pickMouth(talking), featDx, featDy);

      this._drawRotated(ctx, rig, "earring_l", P.earring_l, this.springs.earringL.x * 0.025, faceDx, faceDy);
      if (charId === "baijing") this._drawRotated(ctx, rig, "earring_r", P.earring_r, this.springs.earringR.x * 0.025, faceDx, faceDy);

      const frontDx = hx * 3.9, frontDy = hy * 1.6;
      this._drawBent(ctx, rig, "hair_side_l", P.hair_side_l, this.springs.hairSideL.x * 0.85, 0, frontDx, frontDy, 6);
      this._drawBent(ctx, rig, "hair_side_r", P.hair_side_r, this.springs.hairSideR.x * 0.85, 0, frontDx, frontDy, 6);
      this._drawLayer(ctx, rig, "hair_front", frontDx, frontDy);

      if (charId === "ziye") this._drawLayer(ctx, rig, "veil_top", frontDx * 1.05, frontDy + Math.sin(this.t * 1.7) * 0.5);
      else this._drawRotated(ctx, rig, "whale_clip", P.whale_clip, Math.sin(this.t * 2.0) * 0.015 + this.springs.hairSideR.x * 0.008, frontDx, frontDy);

      ctx.restore(); // head
      ctx.restore(); // body
      this._drawParticles(ctx);
      ctx.restore();
    }
  }

  PetRig.OVERLAY_CHANNELS = OVERLAY_CHANNELS;
  window.PetRig = PetRig;
})();
