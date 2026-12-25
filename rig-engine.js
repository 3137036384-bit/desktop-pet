// Live2D-like layered rig & spring-physics renderer (Canvas 2D, offline, zero deps)
(() => {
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
      // clamp safety
      if (this.x > 40) { this.x = 40; this.v = 0; }
      if (this.x < -40) { this.x = -40; this.v = 0; }
      return this.x;
    }
    impulse(dv) {
      this.v += dv;
    }
  }

  // Draw an image bent smoothly along a quadratic curve (for flowing hair, veil, skirt)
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
      this.rigs = {}; // id -> { manifest, images }
      this.loaded = false;
      this.t = 0;

      // Look / parallax state
      this.targetLookX = 0;
      this.targetLookY = 0;
      this.headLookX = 0;
      this.headLookY = 0;
      this.eyeLookX = 0;
      this.eyeLookY = 0;

      // Blink state
      this.blink = 0;
      this.blinkPhase = "open"; // open | closing | hold | opening
      this.blinkTimer = 2.6;
      this.blinkClock = 0;
      this.doubleBlinkQueued = false;

      // Expression blending
      this.happyAmt = 0;
      this.surprisedAmt = 0;
      this.drowsyAmt = 0;

      // Walk & bounce
      this.walkPhase = 0;
      this.particles = [];

      // Secondary motion springs
      this.springs = {
        hairBackL: new Spring(65, 6.2),
        hairBackR: new Spring(62, 6.0),
        veil:      new Spring(45, 5.2),
        hairSideL: new Spring(110, 8.5),
        hairSideR: new Spring(105, 8.2),
        skirt:     new Spring(75, 7.2),
        earringL:  new Spring(130, 5.5),
        earringR:  new Spring(125, 5.3),
        armL:      new Spring(95, 8.0),
        armR:      new Spring(95, 8.0),
        dragSwing: new Spring(85, 6.5),
        bounceY:   new Spring(220, 14.0),
      };
    }

    async loadAll() {
      const ids = ["ziye", "baijing"];
      await Promise.all(ids.map((id) => this._loadOne(id)));
      this.loaded = true;
    }

    async _loadOne(id) {
      const base = "assets/rig/" + id + "/";
      const resp = await fetch(base + "rig.json");
      const manifest = await resp.json();
      const images = {};
      const entries = Object.keys(manifest.boxes);
      await Promise.all(
        entries.map(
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
    }

    triggerHappyBurst() {
      this.springs.bounceY.impulse(-190);
      this.springs.hairBackL.impulse(-38);
      this.springs.hairBackR.impulse(38);
      this.springs.earringL.impulse(-30);
      this.springs.earringR.impulse(30);
      // Spawn cute hearts & sparkles
      const colors = ["#ff88b8", "#c28bff", "#ffd56b", "#ffa6d0"];
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.particles.push({
          kind: i % 3 === 0 ? "star" : "heart",
          x: 256 + side * (62 + Math.random() * 48),
          y: 120 + Math.random() * 65,
          vx: side * (12 + Math.random() * 18),
          vy: -(28 + Math.random() * 24),
          life: 0,
          maxLife: 1.0 + Math.random() * 0.45,
          size: 8 + Math.random() * 5,
          col: colors[i % colors.length],
        });
      }
    }

    triggerLandSquish() {
      this.springs.bounceY.impulse(145);
      this.springs.hairBackL.impulse(-42);
      this.springs.hairBackR.impulse(42);
      this.springs.skirt.impulse(28);
    }

    update(dt, opts) {
      // opts: { state, facing, vx, vy, talking, lookX, lookY, drowsy }
      this.t += dt;
      const st = opts.state || "idle";
      const facing = opts.facing || 1;
      const vx = opts.vx || 0;
      const vy = opts.vy || 0;

      // Mirror lookX when walking facing left so eyes still follow cursor accurately
      const rawLookX = st === "walk" && facing === -1 ? -opts.lookX : opts.lookX;
      this.targetLookX = Math.max(-1, Math.min(1, rawLookX || 0));
      this.targetLookY = Math.max(-1, Math.min(1, opts.lookY || 0));

      const kHead = 1 - Math.exp(-6.5 * dt);
      const kEye = 1 - Math.exp(-15.0 * dt);
      this.headLookX += (this.targetLookX - this.headLookX) * kHead;
      this.headLookY += (this.targetLookY - this.headLookY) * kHead;
      this.eyeLookX += (this.targetLookX - this.eyeLookX) * kEye;
      this.eyeLookY += (this.targetLookY - this.eyeLookY) * kEye;

      // Expressions
      const happyTarget = st === "click" ? 1 : 0;
      const surpTarget = st === "drag" || st === "fall" ? 1 : 0;
      const drowsyTarget = opts.drowsy ? 1 : 0;
      const kExpr = 1 - Math.exp(-10 * dt);
      this.happyAmt += (happyTarget - this.happyAmt) * kExpr;
      this.surprisedAmt += (surpTarget - this.surprisedAmt) * kExpr;
      this.drowsyAmt += (drowsyTarget - this.drowsyAmt) * (1 - Math.exp(-4 * dt));

      // Blink state machine
      if (this.surprisedAmt > 0.5 || this.happyAmt > 0.5) {
        this.blink = 0;
      } else {
        this.blinkClock += dt;
        if (this.blinkPhase === "open") {
          this.blink = this.drowsyAmt * 0.52;
          if (this.blinkClock >= this.blinkTimer) {
            this.blinkPhase = "closing";
            this.blinkClock = 0;
          }
        } else if (this.blinkPhase === "closing") {
          const p = Math.min(1, this.blinkClock / 0.075);
          this.blink = Math.max(this.drowsyAmt * 0.52, p);
          if (p >= 1) { this.blinkPhase = "hold"; this.blinkClock = 0; }
        } else if (this.blinkPhase === "hold") {
          this.blink = 1;
          if (this.blinkClock >= 0.04) { this.blinkPhase = "opening"; this.blinkClock = 0; }
        } else if (this.blinkPhase === "opening") {
          const p = Math.min(1, this.blinkClock / 0.11);
          this.blink = Math.max(this.drowsyAmt * 0.52, 1 - p);
          if (p >= 1) {
            this.blinkPhase = "open";
            this.blinkClock = 0;
            if (this.doubleBlinkQueued) {
              this.doubleBlinkQueued = false;
              this.blinkTimer = 0.14;
            } else {
              this.doubleBlinkQueued = Math.random() < 0.22;
              this.blinkTimer = 2.4 + Math.random() * 3.4;
            }
          }
        }
      }

      // Walk cycle
      if (st === "walk") {
        this.walkPhase += dt * 7.8;
      } else {
        // Decay smoothly toward neutral stance
        this.walkPhase += (Math.round(this.walkPhase / Math.PI) * Math.PI - this.walkPhase) * Math.min(1, dt * 8);
      }

      // Secondary physics targets (ambient breeze + motion drag + head sway)
      const breeze = Math.sin(this.t * 1.45) * 3.2 + Math.sin(this.t * 2.7) * 1.4;
      const effVx = st === "walk" && facing === -1 ? -vx : vx;
      const dragForce = Math.max(-22, Math.min(22, -effVx * 0.055));
      const vLift = Math.max(-14, Math.min(14, vy * 0.03));

      this.springs.hairBackL.step(breeze + dragForce - this.headLookX * 4.5 + vLift * 0.5, dt);
      this.springs.hairBackR.step(breeze * 0.92 + dragForce - this.headLookX * 4.5 - vLift * 0.5, dt);
      this.springs.veil.step(breeze * 1.25 + dragForce * 1.2 - this.headLookX * 5.0, dt);
      this.springs.hairSideL.step(breeze * 0.45 + dragForce * 0.5 - this.headLookX * 2.5, dt);
      this.springs.hairSideR.step(breeze * 0.45 + dragForce * 0.5 - this.headLookX * 2.5, dt);
      this.springs.skirt.step(breeze * 0.55 + dragForce * 0.75 + (st === "walk" ? Math.sin(this.walkPhase) * 3.5 : 0), dt);
      this.springs.earringL.step(breeze * 0.5 + dragForce * 0.65 - this.headLookX * 3.0, dt);
      this.springs.earringR.step(breeze * 0.5 + dragForce * 0.65 - this.headLookX * 3.0, dt);
      this.springs.armL.step((st === "walk" ? Math.sin(this.walkPhase) * 7 : 0) + dragForce * 0.3, dt);
      this.springs.armR.step((st === "walk" ? -Math.sin(this.walkPhase) * 7 : 0) + dragForce * 0.3, dt);
      this.springs.dragSwing.step(st === "drag" ? Math.max(-18, Math.min(18, -effVx * 0.045)) : 0, dt);
      this.springs.bounceY.step(0, dt);

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy *= Math.exp(-1.1 * dt);
        if (p.life >= p.maxLife) this.particles.splice(i, 1);
      }
    }

    _pickMouth(talking) {
      if (this.surprisedAmt > 0.45) return "mouth_surprised";
      if (this.happyAmt > 0.45) return "mouth_smile";
      if (!talking) return "mouth_neutral";
      // Organic syllable envelope with natural pauses
      const env = Math.sin(this.t * 13.5) * 0.55 + Math.sin(this.t * 21.7 + 1.1) * 0.3 + Math.sin(this.t * 5.2) * 0.25;
      const pause = Math.sin(this.t * 3.1) > -0.65;
      if (!pause || env < -0.18) return "mouth_neutral";
      if (env < 0.28) return "mouth_small";
      return "mouth_open";
    }

    _drawLayer(ctx, rig, name, dx = 0, dy = 0) {
      const img = rig.images[name];
      const box = rig.manifest.boxes[name];
      if (!img || !box) return;
      ctx.drawImage(img, box[0] + dx, box[1] + dy, box[2], box[3]);
    }

    _drawRotated(ctx, rig, name, pivot, angleRad, dx = 0, dy = 0) {
      const img = rig.images[name];
      const box = rig.manifest.boxes[name];
      if (!img || !box) return;
      ctx.save();
      ctx.translate(pivot[0] + dx, pivot[1] + dy);
      ctx.rotate(angleRad);
      ctx.drawImage(img, box[0] - pivot[0], box[1] - pivot[1], box[2], box[3]);
      ctx.restore();
    }

    _drawBent(ctx, rig, name, pivot, bendPx, rotRad, dx = 0, dy = 0, strips = 10) {
      const img = rig.images[name];
      const box = rig.manifest.boxes[name];
      if (!img || !box) return;
      drawBentStrip(ctx, img, box[0] + dx, box[1] + dy, box[2], box[3], pivot[1] + dy, bendPx, rotRad, strips);
    }

    _drawEye(ctx, rig, side, eyeCfg, dx, dy) {
      const irisName = side === "left" ? "eye_l_iris" : "eye_r_iris";
      const lidName = side === "left" ? "eye_l_lid" : "eye_r_lid";
      const irisImg = rig.images[irisName];
      const irisBox = rig.manifest.boxes[irisName];

      // 1. Clip to eye socket polygon and draw moving iris + descending eyelid curtain
      ctx.save();
      ctx.beginPath();
      eyeCfg.socket.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt[0] + dx, pt[1] + dy);
        else ctx.lineTo(pt[0] + dx, pt[1] + dy);
      });
      ctx.closePath();
      ctx.clip();

      if (this.happyAmt > 0.55) {
        // Handled outside tight socket clip below so open upper lashes are fully covered
      } else {
        // Draw iris shifted toward cursor
        if (irisImg && irisBox) {
          const ix = this.eyeLookX * eyeCfg.maxX;
          const iy = this.eyeLookY * eyeCfg.maxY;
          const sc = 1 - this.surprisedAmt * 0.08;
          const cx = eyeCfg.center[0] + dx + ix;
          const cy = eyeCfg.center[1] + dy + iy;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(sc, sc);
          ctx.drawImage(irisImg, irisBox[0] - eyeCfg.center[0], irisBox[1] - eyeCfg.center[1], irisBox[2], irisBox[3]);
          ctx.restore();
        }
        // Eyelid skin curtain during blink / drowsy
        if (this.blink > 0.02) {
          const h = (eyeCfg.lidBotY - eyeCfg.lidTopY + 3) * this.blink;
          ctx.fillStyle = eyeCfg.skinCol;
          ctx.fillRect(eyeCfg.lidX0 - 6 + dx, eyeCfg.lidTopY - 6 + dy, (eyeCfg.lidX1 - eyeCfg.lidX0) + 12, h + 6);
        }
      }
      ctx.restore();

      // 2. Upper lashes / blink line / happy curved eye
      if (this.happyAmt > 0.55) {
        // Cleanly cover open-eye lashes & socket with matching face skin oval, then draw crisp anime ^ ^ happy arch
        const x0 = eyeCfg.lidX0 + 3 + dx;
        const x1 = eyeCfg.lidX1 - 2 + dx;
        const xm = (x0 + x1) * 0.5;
        const ym = (eyeCfg.lidTopY + eyeCfg.lidBotY) * 0.50 + dy;
        ctx.save();
        ctx.fillStyle = eyeCfg.skinCol;
        ctx.beginPath();
        ctx.ellipse(xm, ym - 1.0, (x1 - x0) * 0.62, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = eyeCfg.lashCol;
        ctx.lineWidth = 3.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x0, ym + 4.0);
        ctx.quadraticCurveTo(xm, ym - 7.5, x1, ym + 4.0);
        ctx.stroke();
        ctx.restore();
      } else {
        // Fade original upper lash as eyelid descends past halfway
        const lidAlpha = Math.max(0, 1 - Math.max(0, this.blink - 0.35) * 1.6);
        if (lidAlpha > 0.01) {
          ctx.save();
          ctx.globalAlpha = lidAlpha;
          this._drawLayer(ctx, rig, lidName, dx, dy + this.blink * 3.5);
          ctx.restore();
        }
        // Cover open upper lash cleanly when blink passes 65%
        if (this.blink > 0.65) {
          const xm = (eyeCfg.lidX0 + eyeCfg.lidX1) * 0.5 + dx;
          const ym = (eyeCfg.lidTopY + eyeCfg.lidBotY) * 0.50 + dy;
          ctx.save();
          ctx.globalAlpha = Math.min(1, (this.blink - 0.65) * 3.0);
          ctx.fillStyle = eyeCfg.skinCol;
          ctx.beginPath();
          ctx.ellipse(xm, ym - 1.5, (eyeCfg.lidX1 - eyeCfg.lidX0) * 0.56, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.66, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // Draw smooth descending lash curve when blinking/drowsy
        if (this.blink > 0.12) {
          const x0 = eyeCfg.lidX0 + 1 + dx;
          const x1 = eyeCfg.lidX1 - 1 + dx;
          const xm = (x0 + x1) * 0.5;
          const yEdge = eyeCfg.lidTopY + (eyeCfg.lidBotY - eyeCfg.lidTopY) * this.blink + dy;
          ctx.save();
          ctx.strokeStyle = eyeCfg.lashCol;
          ctx.lineWidth = 2.6 + this.blink * 0.8;
          ctx.lineCap = "round";
          ctx.globalAlpha = Math.min(1, this.blink * 1.5);
          ctx.beginPath();
          // Arch curves slightly upward at open, flattens/curves gently downward when closed
          const curve = -4.5 * (1 - this.blink) + 2.2 * this.blink;
          ctx.moveTo(x0, yEdge - 1.5);
          ctx.quadraticCurveTo(xm, yEdge + curve, x1, yEdge - 1.0);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawParticles(ctx) {
      for (const p of this.particles) {
        const a = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, a * 1.25));
        ctx.fillStyle = p.col;
        ctx.translate(p.x, p.y);
        const s = p.size * (0.75 + 0.35 * Math.sin(p.life * 5));
        if (p.kind === "heart") {
          ctx.beginPath();
          ctx.moveTo(0, s * 0.35);
          ctx.bezierCurveTo(-s, -s * 0.45, -s * 0.55, -s * 1.15, 0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.55, -s * 1.15, s, -s * 0.45, 0, s * 0.35);
          ctx.fill();
        } else {
          // 4-point sparkle
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const ang = (k * Math.PI) / 4;
            const r = k % 2 === 0 ? s * 0.85 : s * 0.25;
            const px = Math.cos(ang) * r;
            const py = Math.sin(ang) * r;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }

    render(ctx, width, height, charId, opts) {
      const rig = this.rigs[charId] || this.rigs.ziye;
      if (!rig) return;
      const m = rig.manifest;
      const P = m.pivots;
      const st = opts.state || "idle";
      const facing = opts.facing || 1;
      const talking = Boolean(opts.talking);

      // Scale 512x512 rig to exact v1 standing height (368px inside 420x420 canvas, feet at y=403)
      // Base bbox is y=36..495 (h=460) -> scale = 368 / 460 = 0.80, offsetY = 36 - 36*0.80 = 7.2
      const scale = (height / 420) * 0.8;
      const offX = (width - 512 * scale) * 0.5;
      const offY = (height / 420) * 7.2;

      // Breathing (subtle organic chest/body expansion)
      const breathSpeed = this.drowsyAmt > 0.3 ? 1.5 : 2.25;
      const breath = Math.sin(this.t * breathSpeed);
      const breathScaleY = 1 + breath * 0.011;
      const breathScaleX = 1 - breath * 0.004;
      const breathLift = -breath * 1.8;

      // Walk bob & lean
      const walkBob = st === "walk" ? -Math.abs(Math.sin(this.walkPhase)) * 5.2 : 0;
      const walkLean = st === "walk" ? 0.038 : 0;
      const legSwingL = st === "walk" ? Math.sin(this.walkPhase) * 0.14 : (st === "drag" ? Math.sin(this.t * 5.5) * 0.07 : 0);
      const legSwingR = st === "walk" ? -Math.sin(this.walkPhase) * 0.14 : (st === "drag" ? -Math.sin(this.t * 5.5 + 0.6) * 0.07 : 0);

      // Drag pendulum swing & bounce
      const dragRot = this.springs.dragSwing.x * 0.014;
      const bounceY = this.springs.bounceY.x * 0.12;

      // Head tilt + subtle idle micro-motion + talking nod
      const idleHeadTilt = Math.sin(this.t * 1.15) * 0.018;
      const talkNod = talking ? Math.sin(this.t * 6.5) * 1.3 : 0;
      const drowsyNod = this.drowsyAmt * 0.05;
      const headAngle = this.headLookX * 0.072 + idleHeadTilt + drowsyNod + (st === "click" ? Math.sin(this.t * 12) * 0.035 : 0);

      // 2.5D Parallax offsets
      const hx = this.headLookX;
      const hy = this.headLookY;

      ctx.save();
      ctx.translate(offX, offY);
      ctx.scale(scale, scale);

      if (st === "walk" && facing === -1) {
        ctx.translate(512, 0);
        ctx.scale(-1, 1);
      }

      // Global body transform (walk bob, jump bounce, drag pendulum)
      ctx.save();
      ctx.translate(P.body[0], P.body[1] + walkBob + bounceY);
      ctx.rotate(walkLean + dragRot);
      ctx.translate(-P.body[0], -P.body[1]);

      // --- 1. BACK VEIL & BACK HAIR (behind body, opposite parallax for 2.5D depth!) ---
      const backDx = -hx * 3.8;
      const backDy = breathLift * 0.85 - hy * 2.0;
      if (charId === "ziye") {
        this._drawBent(ctx, rig, "veil_back", P.veil_back, this.springs.veil.x * 1.35, dragRot * 0.6, backDx, backDy, 10);
      }
      this._drawBent(ctx, rig, "hair_back_l", P.hair_back_l, this.springs.hairBackL.x * 1.4, dragRot * 0.5, backDx, backDy, 11);
      this._drawBent(ctx, rig, "hair_back_r", P.hair_back_r, this.springs.hairBackR.x * 1.4, dragRot * 0.5, backDx, backDy, 11);

      // --- 2. LEGS ---
      this._drawRotated(ctx, rig, "leg_l", P.leg_l, legSwingL, 0, st === "walk" ? Math.max(0, -Math.sin(this.walkPhase)) * -3.5 : 0);
      this._drawRotated(ctx, rig, "leg_r", P.leg_r, legSwingR, 0, st === "walk" ? Math.max(0, Math.sin(this.walkPhase)) * -3.5 : 0);

      // --- 3. TORSO / DRESS / ARMS (with breathing scale & cloth skirt sway) ---
      ctx.save();
      ctx.translate(P.body[0], P.body[1]);
      ctx.scale(breathScaleX, breathScaleY);
      ctx.translate(-P.body[0], -P.body[1]);

      if (charId === "ziye") {
        this._drawRotated(ctx, rig, "arm_r", P.arm_r, this.springs.armR.x * 0.016, 0, 0);
        this._drawBent(ctx, rig, "body_dress", [P.body[0], 295], this.springs.skirt.x * 0.85, 0, 0, 0, 10);
        this._drawRotated(ctx, rig, "arm_l", P.arm_l, this.springs.armL.x * 0.016, 0, 0);
      } else {
        this._drawBent(ctx, rig, "body_dress", [P.body[0], 315], this.springs.skirt.x * 0.85, 0, 0, 0, 10);
        // Daisy bouquet + sleeves gently bob with breathing
        this._drawRotated(ctx, rig, "bouquet_arms", P.bouquet_arms, Math.sin(this.t * 1.8) * 0.012 + this.springs.skirt.x * 0.004, 0, breathLift * 0.45);
      }
      this._drawLayer(ctx, rig, "neck", 0, breathLift * 0.35);
      ctx.restore();

      // --- 4. HEAD GROUP (pivoted at neck/chin, 2.5D parallax inside!) ---
      ctx.save();
      ctx.translate(P.head[0] + hx * 2.2, P.head[1] + breathLift + talkNod + hy * 1.6);
      ctx.rotate(headAngle);
      ctx.translate(-P.head[0], -P.head[1]);

      // Face base
      const faceDx = hx * 1.6;
      const faceDy = hy * 1.1;
      this._drawLayer(ctx, rig, "head_base", faceDx, faceDy);

      // Eyes & mouth (stronger forward parallax -> 2.5D head turn!)
      const featDx = hx * 3.2;
      const featDy = hy * 2.0;
      this._drawEye(ctx, rig, "left", m.eyes.left, featDx, featDy);
      this._drawEye(ctx, rig, "right", m.eyes.right, featDx, featDy);

      // Rosy blush (subtle normally, vibrant when happy)
      const blushAlpha = 0.16 + this.happyAmt * 0.78;
      if (blushAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = blushAlpha;
        this._drawLayer(ctx, rig, "blush", featDx, featDy);
        ctx.restore();
      }

      // Mouth (lip-flap when talking, smile when happy, 'o' when dragged)
      const mouthName = this._pickMouth(talking);
      this._drawLayer(ctx, rig, mouthName, featDx, featDy);

      // Earrings (dangling pendulum springs)
      this._drawRotated(ctx, rig, "earring_l", P.earring_l, this.springs.earringL.x * 0.026, faceDx, faceDy);
      if (charId === "baijing") {
        this._drawRotated(ctx, rig, "earring_r", P.earring_r, this.springs.earringR.x * 0.026, faceDx, faceDy);
      }

      // Side face-framing hair locks
      const frontDx = hx * 4.0;
      const frontDy = hy * 1.7;
      this._drawBent(ctx, rig, "hair_side_l", P.hair_side_l, this.springs.hairSideL.x * 0.85, 0, frontDx, frontDy, 6);
      this._drawBent(ctx, rig, "hair_side_r", P.hair_side_r, this.springs.hairSideR.x * 0.85, 0, frontDx, frontDy, 6);

      // Front hair / bangs / crown
      this._drawLayer(ctx, rig, "hair_front", frontDx, frontDy);

      // Top veil (紫夜) or whale hair clip (白鲸)
      if (charId === "ziye") {
        this._drawLayer(ctx, rig, "veil_top", frontDx * 1.05, frontDy + Math.sin(this.t * 1.9) * 0.6);
      } else {
        this._drawRotated(ctx, rig, "whale_clip", P.whale_clip, Math.sin(this.t * 2.2) * 0.018 + this.springs.hairSideR.x * 0.008, frontDx, frontDy);
      }

      ctx.restore(); // end head
      ctx.restore(); // end body

      // Particles (hearts & sparkles on click)
      this._drawParticles(ctx);

      ctx.restore();
    }
  }

  window.PetRig = PetRig;
})();
