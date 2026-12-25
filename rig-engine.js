// Live2D-like layered rig & spring-physics renderer v2.1 (Canvas 2D, offline, zero deps)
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
      if (this.x > 45) { this.x = 45; this.v = 0; }
      if (this.x < -45) { this.x = -45; this.v = 0; }
      return this.x;
    }
    impulse(dv) {
      this.v += dv;
    }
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
      this.rigs = {};
      this.loaded = false;
      this.t = 0;

      this.targetLookX = 0;
      this.targetLookY = 0;
      this.headLookX = 0;
      this.headLookY = 0;
      this.eyeLookX = 0;
      this.eyeLookY = 0;

      // Blink state
      this.blink = 0;
      this.blinkPhase = "open";
      this.blinkTimer = 2.6;
      this.blinkClock = 0;
      this.doubleBlinkQueued = false;

      // Expression & pose blending (0..1)
      this.happyAmt = 0;
      this.surprisedAmt = 0;
      this.drowsyAmt = 0;
      this.shyAmt = 0;
      this.poutAmt = 0;
      this.danceAmt = 0;
      this.sitAmt = 0;
      this.sleepAmt = 0;

      // Interaction details
      this.petTiltDir = 1;
      this.poutSide = 0; // -1 left cheek, +1 right cheek
      this.wakeTimer = 0; // >0 during wake-up stretch/yawn
      this.zzzClock = 0;
      this.danceNoteClock = 0;
      this.petHeartClock = 0;

      this.walkPhase = 0;
      this.dancePhase = 0;
      this.particles = [];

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
        recoilX:   new Spring(240, 13.0),
      };
    }

    async loadAll() {
      await Promise.all(["ziye", "baijing"].map((id) => this._loadOne(id)));
      this.loaded = true;
    }

    async _loadOne(id) {
      const base = "assets/rig/" + id + "/";
      const resp = await fetch(base + "rig.json");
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
    }

    // Map canvas (420x420) point to 512x512 rig space and return "head" | "cheek_l" | "cheek_r" | "body"
    hitZone(charId, canvasX, canvasY, canvasW, canvasH, mirrored) {
      const rig = this.rigs[charId] || this.rigs.ziye;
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
        if (Math.hypot(rx - cx, ry - cy) <= r + 4) {
          return i === 0 ? "cheek_l" : "cheek_r";
        }
      }
      const [hx0, hy0, hx1, hy1] = z.head;
      if (rx >= hx0 && rx <= hx1 && ry >= hy0 && ry <= hy1) return "head";
      return "body";
    }

    triggerHappyBurst() {
      this.springs.bounceY.impulse(-190);
      this.springs.hairBackL.impulse(-38);
      this.springs.hairBackR.impulse(38);
      this.springs.earringL.impulse(-30);
      this.springs.earringR.impulse(30);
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

    triggerPetPulse(dir = 1) {
      this.petTiltDir = dir >= 0 ? 1 : -1;
      this.springs.bounceY.impulse(45);
      this.springs.hairSideL.impulse(-16 * this.petTiltDir);
      this.springs.hairSideR.impulse(-16 * this.petTiltDir);
      this.springs.earringL.impulse(14 * this.petTiltDir);
      this.springs.earringR.impulse(14 * this.petTiltDir);
    }

    triggerCheekPoke(side = -1) {
      this.poutSide = side;
      this.springs.recoilX.impulse(-side * 165);
      this.springs.bounceY.impulse(-65);
      this.springs.hairBackL.impulse(-side * 28);
      this.springs.hairBackR.impulse(-side * 28);
    }

    triggerDanceStart() {
      this.dancePhase = 0;
      this.danceNoteClock = 0;
      this.springs.bounceY.impulse(-170);
      this._spawnNote();
      this._spawnNote();
    }

    triggerWakeStretch() {
      this.wakeTimer = 1.25;
      this.springs.bounceY.impulse(-75);
      this.springs.hairBackL.impulse(-18);
      this.springs.hairBackR.impulse(18);
    }

    triggerLandSquish() {
      this.springs.bounceY.impulse(145);
      this.springs.hairBackL.impulse(-42);
      this.springs.hairBackR.impulse(42);
      this.springs.skirt.impulse(28);
    }

    _spawnNote() {
      const side = Math.random() < 0.5 ? -1 : 1;
      const cols = ["#ff88c2", "#b388ff", "#ffd166", "#80d8ff"];
      this.particles.push({
        kind: "note",
        text: Math.random() < 0.5 ? "♪" : "♫",
        x: 256 + side * (55 + Math.random() * 55),
        y: 95 + Math.random() * 55,
        vx: side * (16 + Math.random() * 16),
        vy: -(32 + Math.random() * 20),
        life: 0,
        maxLife: 1.25 + Math.random() * 0.4,
        size: 16 + Math.random() * 6,
        col: cols[Math.floor(Math.random() * cols.length)],
      });
    }

    _spawnZzz() {
      this.particles.push({
        kind: "zzz",
        text: Math.random() < 0.5 ? "Z" : "z",
        x: 298 + Math.random() * 18,
        y: 122 + Math.random() * 12,
        vx: 14 + Math.random() * 8,
        vy: -(24 + Math.random() * 10),
        life: 0,
        maxLife: 2.2,
        size: 15 + Math.random() * 7,
        col: "#a88ee0",
      });
    }

    update(dt, opts) {
      this.t += dt;
      const st = opts.state || "idle";
      const facing = opts.facing || 1;
      const vx = opts.vx || 0;
      const vy = opts.vy || 0;

      if (this.wakeTimer > 0) this.wakeTimer = Math.max(0, this.wakeTimer - dt);

      const rawLookX = st === "walk" && facing === -1 ? -opts.lookX : opts.lookX;
      this.targetLookX = st === "sleep" ? 0 : Math.max(-1, Math.min(1, rawLookX || 0));
      this.targetLookY = st === "sleep" ? 0.25 : Math.max(-1, Math.min(1, opts.lookY || 0));

      const kHead = 1 - Math.exp(-6.5 * dt);
      const kEye = 1 - Math.exp(-15.0 * dt);
      this.headLookX += (this.targetLookX - this.headLookX) * kHead;
      this.headLookY += (this.targetLookY - this.headLookY) * kHead;
      this.eyeLookX += (this.targetLookX - this.eyeLookX) * kEye;
      this.eyeLookY += (this.targetLookY - this.eyeLookY) * kEye;

      // Smooth pose/expression blending
      const kExpr = 1 - Math.exp(-10 * dt);
      const kPose = 1 - Math.exp(-4.5 * dt);
      this.happyAmt += ((st === "click" || st === "dance" ? 1 : 0) - this.happyAmt) * kExpr;
      this.surprisedAmt += ((st === "drag" || st === "fall" ? 1 : 0) - this.surprisedAmt) * kExpr;
      this.shyAmt += ((st === "petting" ? 1 : 0) - this.shyAmt) * kExpr;
      this.poutAmt += ((st === "pout" ? 1 : 0) - this.poutAmt) * kExpr;
      this.danceAmt += ((st === "dance" ? 1 : 0) - this.danceAmt) * kExpr;
      this.sitAmt += ((st === "sit" ? 1 : 0) - this.sitAmt) * kPose;
      this.sleepAmt += ((st === "sleep" ? 1 : 0) - this.sleepAmt) * (1 - Math.exp(-(st === "sleep" ? 1.8 : 5.5) * dt));
      this.drowsyAmt += ((opts.drowsy && st !== "sleep" ? 1 : 0) - this.drowsyAmt) * (1 - Math.exp(-4 * dt));

      // Blink state machine
      if (this.sleepAmt > 0.35) {
        this.blink = Math.min(1, 0.35 + this.sleepAmt * 0.72);
      } else if (this.surprisedAmt > 0.5 || this.happyAmt > 0.5 || this.shyAmt > 0.5) {
        this.blink = 0;
      } else if (this.poutAmt > 0.4) {
        this.blink = 0.26 * this.poutAmt;
      } else {
        this.blinkClock += dt;
        const baseBlink = this.drowsyAmt * 0.55;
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
          const p = Math.min(1, this.blinkClock / 0.11);
          this.blink = Math.max(baseBlink, 1 - p);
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

      // Walk & Dance phases
      if (st === "walk") {
        this.walkPhase += dt * 7.8;
      } else {
        this.walkPhase += (Math.round(this.walkPhase / Math.PI) * Math.PI - this.walkPhase) * Math.min(1, dt * 8);
      }
      if (st === "dance") {
        this.dancePhase += dt * 5.2;
        this.danceNoteClock += dt;
        if (this.danceNoteClock >= 0.42) {
          this.danceNoteClock = 0;
          this._spawnNote();
        }
      }

      // Shy petting floating hearts
      if (st === "petting") {
        this.petHeartClock += dt;
        if (this.petHeartClock >= 0.48) {
          this.petHeartClock = 0;
          const side = Math.random() < 0.5 ? -1 : 1;
          this.particles.push({
            kind: "heart",
            x: 256 + side * (55 + Math.random() * 42),
            y: 105 + Math.random() * 35,
            vx: side * (8 + Math.random() * 10),
            vy: -(24 + Math.random() * 14),
            life: 0,
            maxLife: 1.1,
            size: 7 + Math.random() * 4,
            col: Math.random() < 0.5 ? "#ff88b8" : "#ffa8d2",
          });
        }
      }

      // Sleeping Zzz particles
      if (st === "sleep" && this.sleepAmt > 0.65) {
        this.zzzClock += dt;
        if (this.zzzClock >= 0.85) {
          this.zzzClock = 0;
          this._spawnZzz();
        }
      }

      // Secondary physics targets
      const breeze = Math.sin(this.t * 1.45) * (this.sleepAmt > 0.5 ? 1.4 : 3.2) + Math.sin(this.t * 2.7) * 1.1;
      const effVx = st === "walk" && facing === -1 ? -vx : vx;
      const dragForce = Math.max(-22, Math.min(22, -effVx * 0.055));
      const danceWave = this.danceAmt * Math.sin(this.dancePhase) * 11.5;
      const vLift = Math.max(-14, Math.min(14, vy * 0.03));

      this.springs.hairBackL.step(breeze + dragForce + danceWave - this.headLookX * 4.5 + vLift * 0.5, dt);
      this.springs.hairBackR.step(breeze * 0.92 + dragForce + danceWave - this.headLookX * 4.5 - vLift * 0.5, dt);
      this.springs.veil.step(breeze * 1.25 + dragForce * 1.2 + danceWave * 1.1 - this.headLookX * 5.0, dt);
      this.springs.hairSideL.step(breeze * 0.45 + dragForce * 0.5 + danceWave * 0.45 - this.headLookX * 2.5, dt);
      this.springs.hairSideR.step(breeze * 0.45 + dragForce * 0.5 + danceWave * 0.45 - this.headLookX * 2.5, dt);
      this.springs.skirt.step(breeze * 0.55 + dragForce * 0.75 + danceWave * 0.9 + (st === "walk" ? Math.sin(this.walkPhase) * 3.5 : 0), dt);
      this.springs.earringL.step(breeze * 0.5 + dragForce * 0.65 + danceWave * 0.7 - this.headLookX * 3.0, dt);
      this.springs.earringR.step(breeze * 0.5 + dragForce * 0.65 + danceWave * 0.7 - this.headLookX * 3.0, dt);
      const wakeArmLift = this.wakeTimer > 0.35 ? -Math.sin(((this.wakeTimer - 0.35) / 0.9) * Math.PI) * 14 : 0;
      const danceArm = this.danceAmt * Math.sin(this.dancePhase * 2) * 13;
      this.springs.armL.step((st === "walk" ? Math.sin(this.walkPhase) * 7 : 0) + dragForce * 0.3 + danceArm + wakeArmLift, dt);
      this.springs.armR.step((st === "walk" ? -Math.sin(this.walkPhase) * 7 : 0) + dragForce * 0.3 - danceArm - wakeArmLift, dt);
      this.springs.dragSwing.step(st === "drag" ? Math.max(-18, Math.min(18, -effVx * 0.045)) : 0, dt);
      this.springs.bounceY.step(0, dt);
      this.springs.recoilX.step(0, dt);

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "zzz") p.x += Math.sin(p.life * 3.5) * 10 * dt;
        else p.vy *= Math.exp(-1.1 * dt);
        if (p.life >= p.maxLife) this.particles.splice(i, 1);
      }
    }

    _pickMouth(talking) {
      if (this.wakeTimer > 0.35 && this.wakeTimer < 1.05) return "mouth_yawn";
      if (this.sleepAmt > 0.5) return Math.sin(this.t * 1.15) > 0.78 ? "mouth_small" : "mouth_neutral";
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

      const isHappyArc = this.happyAmt > 0.55 || this.shyAmt > 0.55;
      const isSleepClosed = this.sleepAmt > 0.65;

      // 1. Clipped iris & descending eyelid
      ctx.save();
      ctx.beginPath();
      eyeCfg.socket.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt[0] + dx, pt[1] + dy);
        else ctx.lineTo(pt[0] + dx, pt[1] + dy);
      });
      ctx.closePath();
      ctx.clip();

      if (!isHappyArc && !isSleepClosed) {
        if (irisImg && irisBox) {
          const ix = this.eyeLookX * eyeCfg.maxX + (this.poutAmt > 0.3 ? -this.poutSide * 1.8 : 0);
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
        if (this.blink > 0.02) {
          const h = (eyeCfg.lidBotY - eyeCfg.lidTopY + 3) * this.blink;
          ctx.fillStyle = eyeCfg.skinCol;
          ctx.fillRect(eyeCfg.lidX0 - 6 + dx, eyeCfg.lidTopY - 6 + dy, (eyeCfg.lidX1 - eyeCfg.lidX0) + 12, h + 6);
        }
      }
      ctx.restore();

      // 2. Upper lashes / happy ^ ^ / shy curved / peaceful sleep closed
      const x0 = eyeCfg.lidX0 + 3 + dx;
      const x1 = eyeCfg.lidX1 - 2 + dx;
      const xm = (x0 + x1) * 0.5;
      const ym = (eyeCfg.lidTopY + eyeCfg.lidBotY) * 0.50 + dy;

      if (isSleepClosed) {
        // Peaceful downward-curved sleeping eye
        ctx.save();
        ctx.fillStyle = eyeCfg.skinCol;
        ctx.beginPath();
        ctx.ellipse(xm, ym - 1.0, (x1 - x0) * 0.62, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = eyeCfg.lashCol;
        ctx.lineWidth = 3.0;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x0, ym + 0.5);
        ctx.quadraticCurveTo(xm, ym + 6.5, x1, ym + 0.5);
        ctx.stroke();
        ctx.restore();
      } else if (isHappyArc) {
        // Joyful ^ ^ or shy bashful curved eye
        ctx.save();
        ctx.fillStyle = eyeCfg.skinCol;
        ctx.beginPath();
        ctx.ellipse(xm, ym - 1.0, (x1 - x0) * 0.62, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = eyeCfg.lashCol;
        ctx.lineWidth = 3.3;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (this.shyAmt > 0.55) {
          // Soft shy gentle curve (slightly lower & tender)
          ctx.moveTo(x0 + 1, ym + 3.0);
          ctx.quadraticCurveTo(xm, ym - 4.8, x1 - 1, ym + 3.0);
        } else {
          ctx.moveTo(x0, ym + 4.0);
          ctx.quadraticCurveTo(xm, ym - 7.5, x1, ym + 4.0);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        const lidAlpha = Math.max(0, 1 - Math.max(0, this.blink - 0.35) * 1.6);
        if (lidAlpha > 0.01) {
          ctx.save();
          ctx.globalAlpha = lidAlpha;
          this._drawLayer(ctx, rig, lidName, dx, dy + this.blink * 3.5);
          ctx.restore();
        }
        if (this.blink > 0.65) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, (this.blink - 0.65) * 3.0);
          ctx.fillStyle = eyeCfg.skinCol;
          ctx.beginPath();
          ctx.ellipse(xm, ym - 1.5, (eyeCfg.lidX1 - eyeCfg.lidX0) * 0.56, (eyeCfg.lidBotY - eyeCfg.lidTopY) * 0.66, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (this.blink > 0.12) {
          const yEdge = eyeCfg.lidTopY + (eyeCfg.lidBotY - eyeCfg.lidTopY) * this.blink + dy;
          ctx.save();
          ctx.strokeStyle = eyeCfg.lashCol;
          ctx.lineWidth = 2.6 + this.blink * 0.8;
          ctx.lineCap = "round";
          ctx.globalAlpha = Math.min(1, this.blink * 1.5);
          ctx.beginPath();
          const curve = -4.5 * (1 - this.blink) + 2.6 * this.blink;
          ctx.moveTo(x0 - 2, yEdge - 1.2);
          ctx.quadraticCurveTo(xm, yEdge + curve, x1 + 1, yEdge - 0.8);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawPuffedCheeks(ctx, rig, dx, dy) {
      if (this.poutAmt < 0.05 || !rig.manifest.zones) return;
      const z = rig.manifest.zones;
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.poutAmt);
      for (let i = 0; i < z.cheeks.length; i++) {
        const [cx, cy] = z.cheeks[i];
        const isPoked = (i === 0 && this.poutSide <= 0) || (i === 1 && this.poutSide >= 0);
        const swell = isPoked ? 1.15 : 0.92;
        const px = cx + dx + (i === 0 ? -3.5 : 3.5) * this.poutAmt;
        const py = cy + dy + 2.0 * this.poutAmt;
        // Soft puffed skin bulge
        ctx.fillStyle = z.skinCol;
        ctx.beginPath();
        ctx.ellipse(px, py, 12.5 * swell, 9.5 * swell, 0, 0, Math.PI * 2);
        ctx.fill();
        // Rosy tint on puffed cheek
        ctx.fillStyle = "rgba(255, 146, 168, 0.34)";
        ctx.beginPath();
        ctx.ellipse(px, py, 10.5 * swell, 7.5 * swell, 0, 0, Math.PI * 2);
        ctx.fill();
        // Delicate anime puff contour arc
        ctx.strokeStyle = z.cheekLineCol;
        ctx.lineWidth = 1.9;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (i === 0) {
          ctx.arc(px - 1, py + 1, 9.5 * swell, Math.PI * 0.65, Math.PI * 1.28);
        } else {
          ctx.arc(px + 1, py + 1, 9.5 * swell, -Math.PI * 0.28, Math.PI * 0.35);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawShyLines(ctx, rig, dx, dy) {
      if (this.shyAmt < 0.2 || !rig.manifest.zones) return;
      const z = rig.manifest.zones;
      ctx.save();
      ctx.globalAlpha = Math.min(0.82, (this.shyAmt - 0.15) * 1.1);
      ctx.strokeStyle = "#f07c9c";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      for (const [cx, cy] of z.cheeks) {
        for (let k = -1; k <= 1; k++) {
          const sx = cx + dx + k * 5.2;
          const sy = cy + dy + 1.5;
          ctx.beginPath();
          ctx.moveTo(sx + 2.0, sy - 3.5);
          ctx.lineTo(sx - 2.0, sy + 3.5);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    _drawParticles(ctx) {
      for (const p of this.particles) {
        const a = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, a * 1.25));
        ctx.fillStyle = p.col;
        ctx.translate(p.x, p.y);
        if (p.kind === "zzz" || p.kind === "note") {
          const sc = p.kind === "zzz" ? (0.7 + 0.55 * (p.life / p.maxLife)) : (0.85 + 0.25 * Math.sin(p.life * 6));
          ctx.scale(sc, sc);
          ctx.font = "bold " + Math.round(p.size) + "px 'Microsoft YaHei', sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.strokeText(p.text, 0, 0);
          ctx.fillText(p.text, 0, 0);
        } else if (p.kind === "heart") {
          const s = p.size * (0.75 + 0.35 * Math.sin(p.life * 5));
          ctx.beginPath();
          ctx.moveTo(0, s * 0.35);
          ctx.bezierCurveTo(-s, -s * 0.45, -s * 0.55, -s * 1.15, 0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.55, -s * 1.15, s, -s * 0.45, 0, s * 0.35);
          ctx.fill();
        } else {
          const s = p.size * (0.75 + 0.35 * Math.sin(p.life * 5));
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

      const scale = (height / 420) * 0.8;
      const offX = (width - 512 * scale) * 0.5;
      const offY = (height / 420) * 7.2;

      // Breathing (slower & deeper during layered sleep)
      const breathSpeed = this.sleepAmt > 0.4 ? 1.15 : (this.drowsyAmt > 0.3 ? 1.5 : 2.25);
      const breath = Math.sin(this.t * breathSpeed);
      const wakeStretch = this.wakeTimer > 0.2 ? Math.sin(((this.wakeTimer - 0.2) / 1.05) * Math.PI) * 0.036 : 0;
      const breathScaleY = 1 + breath * (this.sleepAmt > 0.4 ? 0.017 : 0.011) + wakeStretch;
      const breathScaleX = 1 - breath * 0.004 + this.sleepAmt * 0.045 + this.sitAmt * 0.035;
      const breathLift = -breath * (this.sleepAmt > 0.4 ? 2.4 : 1.8) - wakeStretch * 45;

      // Walk, Dance, Sit & Sleep offsets
      const walkBob = st === "walk" ? -Math.abs(Math.sin(this.walkPhase)) * 5.2 : 0;
      const danceBob = -this.danceAmt * Math.abs(Math.sin(this.dancePhase * 2)) * 11.0;
      const danceSway = this.danceAmt * Math.sin(this.dancePhase) * 0.068;
      const sitSettle = this.sitAmt * 11.0;
      const sleepSettle = this.sleepAmt * 22.0;

      const walkLean = st === "walk" ? 0.038 : 0;
      const dragRot = this.springs.dragSwing.x * 0.014;
      const bounceY = this.springs.bounceY.x * 0.12;
      const recoilX = this.springs.recoilX.x * 0.09;

      // Legs: walk alternating | sit dangling & swinging | dance tapping | drag kicking | sleep tucked
      let legSwingL = 0, legSwingR = 0, legLiftL = 0, legLiftR = 0;
      if (st === "walk") {
        legSwingL = Math.sin(this.walkPhase) * 0.14;
        legSwingR = -Math.sin(this.walkPhase) * 0.14;
        legLiftL = Math.max(0, -Math.sin(this.walkPhase)) * -3.5;
        legLiftR = Math.max(0, Math.sin(this.walkPhase)) * -3.5;
      } else if (this.sitAmt > 0.05) {
        legSwingL = this.sitAmt * (0.14 + Math.sin(this.t * 2.4) * 0.14);
        legSwingR = this.sitAmt * (-0.08 + Math.sin(this.t * 2.4 + 1.3) * 0.14);
        legLiftL = this.sitAmt * 4.0;
        legLiftR = this.sitAmt * 4.0;
      } else if (this.danceAmt > 0.05) {
        legSwingL = this.danceAmt * Math.sin(this.dancePhase * 2) * 0.12;
        legSwingR = -this.danceAmt * Math.sin(this.dancePhase * 2) * 0.12;
      } else if (st === "drag") {
        legSwingL = Math.sin(this.t * 5.5) * 0.08;
        legSwingR = -Math.sin(this.t * 5.5 + 0.6) * 0.08;
      }

      // Head tilt: look + idle + shy tilt into hand + pout recoil + dance groove + sleep rest
      const idleHeadTilt = Math.sin(this.t * 1.15) * (this.sleepAmt > 0.5 ? 0.008 : 0.018);
      const talkNod = talking && this.sleepAmt < 0.3 ? Math.sin(this.t * 6.5) * 1.3 : 0;
      const shyTilt = this.shyAmt * 0.095 * this.petTiltDir;
      const poutTilt = this.poutAmt * -0.06 * (this.poutSide || 1);
      const sleepHeadTilt = this.sleepAmt * (0.135 + breath * 0.022);
      const drowsyNod = this.drowsyAmt * 0.055;
      const headAngle =
        this.headLookX * 0.072 * (1 - this.sleepAmt) +
        idleHeadTilt + drowsyNod + shyTilt + poutTilt + sleepHeadTilt +
        (st === "click" ? Math.sin(this.t * 12) * 0.035 : 0) +
        this.danceAmt * Math.sin(this.dancePhase) * 0.085;

      const hx = this.headLookX * (1 - this.sleepAmt);
      const hy = this.headLookY * (1 - this.sleepAmt);

      ctx.save();
      ctx.translate(offX, offY);
      ctx.scale(scale, scale);

      if (st === "walk" && facing === -1) {
        ctx.translate(512, 0);
        ctx.scale(-1, 1);
      }

      // Global body transform
      ctx.save();
      ctx.translate(P.body[0] + recoilX * 0.45, P.body[1] + walkBob + danceBob + bounceY + sitSettle + sleepSettle);
      ctx.rotate(walkLean + dragRot + danceSway);
      ctx.translate(-P.body[0], -P.body[1]);

      // --- 1. BACK VEIL & BACK HAIR ---
      const backDx = -hx * 3.8;
      const backDy = breathLift * 0.85 - hy * 2.0;
      if (charId === "ziye") {
        this._drawBent(ctx, rig, "veil_back", P.veil_back, this.springs.veil.x * 1.35, dragRot * 0.6, backDx, backDy, 10);
      }
      this._drawBent(ctx, rig, "hair_back_l", P.hair_back_l, this.springs.hairBackL.x * 1.4, dragRot * 0.5, backDx, backDy, 11);
      this._drawBent(ctx, rig, "hair_back_r", P.hair_back_r, this.springs.hairBackR.x * 1.4, dragRot * 0.5, backDx, backDy, 11);

      // --- 2. LEGS (tucked softly under skirt when sleeping) ---
      const legTuckY = -this.sleepAmt * 18.0;
      this._drawRotated(ctx, rig, "leg_l", P.leg_l, legSwingL - this.sleepAmt * 0.08, 0, legLiftL + legTuckY);
      this._drawRotated(ctx, rig, "leg_r", P.leg_r, legSwingR + this.sleepAmt * 0.08, 0, legLiftR + legTuckY);

      // --- 3. TORSO / DRESS / ARMS ---
      ctx.save();
      ctx.translate(P.body[0], P.body[1]);
      ctx.scale(breathScaleX, breathScaleY);
      ctx.translate(-P.body[0], -P.body[1]);

      if (charId === "ziye") {
        this._drawRotated(ctx, rig, "arm_r", P.arm_r, this.springs.armR.x * 0.018, 0, 0);
        this._drawBent(ctx, rig, "body_dress", [P.body[0], 295], this.springs.skirt.x * 0.85, 0, 0, 0, 10);
        this._drawRotated(ctx, rig, "arm_l", P.arm_l, this.springs.armL.x * 0.018, 0, 0);
      } else {
        this._drawBent(ctx, rig, "body_dress", [P.body[0], 315], this.springs.skirt.x * 0.85, 0, 0, 0, 10);
        const bqDance = this.danceAmt * Math.sin(this.dancePhase * 2) * 0.065;
        this._drawRotated(ctx, rig, "bouquet_arms", P.bouquet_arms, Math.sin(this.t * 1.8) * 0.012 + bqDance + this.springs.skirt.x * 0.004, 0, breathLift * 0.45);
      }
      this._drawLayer(ctx, rig, "neck", 0, breathLift * 0.35);
      ctx.restore();

      // --- 4. HEAD GROUP ---
      const sleepHeadDrop = this.sleepAmt * (7.5 + breath * 1.5);
      ctx.save();
      ctx.translate(P.head[0] + hx * 2.2 + recoilX * 0.6, P.head[1] + breathLift + talkNod + hy * 1.6 + sleepHeadDrop);
      ctx.rotate(headAngle);
      ctx.translate(-P.head[0], -P.head[1]);

      const faceDx = hx * 1.6;
      const faceDy = hy * 1.1;
      this._drawLayer(ctx, rig, "head_base", faceDx, faceDy);

      const featDx = hx * 3.2;
      const featDy = hy * 2.0;
      this._drawEye(ctx, rig, "left", m.eyes.left, featDx, featDy);
      this._drawEye(ctx, rig, "right", m.eyes.right, featDx, featDy);

      // Rosy blush (strongest when shy/petting or happy)
      const blushAlpha = Math.min(1, 0.16 + this.happyAmt * 0.72 + this.shyAmt * 0.84 + this.poutAmt * 0.38);
      if (blushAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = blushAlpha;
        this._drawLayer(ctx, rig, "blush", featDx, featDy);
        ctx.restore();
      }
      this._drawShyLines(ctx, rig, featDx, featDy);
      this._drawPuffedCheeks(ctx, rig, featDx, featDy);

      // Mouth
      this._drawLayer(ctx, rig, this._pickMouth(talking), featDx, featDy);

      // Earrings
      this._drawRotated(ctx, rig, "earring_l", P.earring_l, this.springs.earringL.x * 0.026, faceDx, faceDy);
      if (charId === "baijing") {
        this._drawRotated(ctx, rig, "earring_r", P.earring_r, this.springs.earringR.x * 0.026, faceDx, faceDy);
      }

      // Side hair & Front hair & Top accessory
      const frontDx = hx * 4.0;
      const frontDy = hy * 1.7;
      this._drawBent(ctx, rig, "hair_side_l", P.hair_side_l, this.springs.hairSideL.x * 0.85, 0, frontDx, frontDy, 6);
      this._drawBent(ctx, rig, "hair_side_r", P.hair_side_r, this.springs.hairSideR.x * 0.85, 0, frontDx, frontDy, 6);
      this._drawLayer(ctx, rig, "hair_front", frontDx, frontDy);

      if (charId === "ziye") {
        this._drawLayer(ctx, rig, "veil_top", frontDx * 1.05, frontDy + Math.sin(this.t * 1.9) * 0.6);
      } else {
        this._drawRotated(ctx, rig, "whale_clip", P.whale_clip, Math.sin(this.t * 2.2) * 0.018 + this.springs.hairSideR.x * 0.008, frontDx, frontDy);
      }

      ctx.restore(); // head
      ctx.restore(); // body

      this._drawParticles(ctx);
      ctx.restore();
    }
  }

  window.PetRig = PetRig;
})();
