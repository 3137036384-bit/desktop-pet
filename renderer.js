(() => {
  const canvas = document.getElementById("pet-canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  // Per-character animation sets. 紫夜 keeps the original frames; 白鲸 has smoother sets.
  const CHARACTERS = {
    ziye: {
      dir: "assets/frames",
      counts: { idle: 6, walk: 4, sleep: 4, click: 4, drag: 4 },
      ms: { idle: 260, walk: 165, sleep: 360, click: 145, drag: 165 },
    },
    baijing: {
      dir: "assets/frames2",
      counts: { idle: 8, walk: 6, sleep: 4, click: 5, drag: 4 },
      ms: { idle: 210, walk: 115, sleep: 360, click: 150, drag: 165 },
    },
  };
  let character = "ziye";
  let FRAME_COUNTS = CHARACTERS[character].counts;
  let FRAME_MS = CHARACTERS[character].ms;

  function applyCharacter(id) {
    if (!CHARACTERS[id]) id = "ziye";
    character = id;
    FRAME_COUNTS = CHARACTERS[id].counts;
    FRAME_MS = CHARACTERS[id].ms;
    frameIndex = 0;
    lastFrameTime = performance.now();
    drawCurrentFrame();
    console.log("CHARACTER_ACTIVE:" + id);
  }

  const SLEEP_AFTER_MS = 60 * 1000; // ~1 minute without interaction

  const sprites = {};
  let loaded = false;

  // Pet state machine
  let state = "idle"; // idle | walk | sleep | click | drag | fall
  let facing = 1; // 1 = right, -1 = left
  let frameIndex = 0;
  let lastFrameTime = performance.now();
  let lastInteractionTime = performance.now();
  let stateEndTime = performance.now() + 4000;

  // Position & physics
  let posX = 0;
  let posY = 0;
  let workArea = { x: 0, y: 0, width: 1280, height: 720 };
  let floorY = 500;
  let fallVy = 0;
  const WALK_SPEED = 62; // px/sec
  const GRAVITY = 1550; // px/sec^2

  // Pointer / drag tracking
  let pointerDown = false;
  let isDragging = false;
  let downClientX = 0;
  let downClientY = 0;
  let ignoringMouse = false;

  function loadAllSprites() {
    const promises = [];
    for (const [cid, cfg] of Object.entries(CHARACTERS)) {
      sprites[cid] = {};
      for (const [key, count] of Object.entries(cfg.counts)) {
        sprites[cid][key] = new Array(count);
        for (let i = 0; i < count; i++) {
          promises.push(
            new Promise((resolve, reject) => {
              const img = new Image();
              img.onload = () => {
                sprites[cid][key][i] = img;
                resolve();
              };
              img.onerror = () => reject(new Error("load failed: " + cfg.dir + "/" + key + "_" + i));
              img.src = cfg.dir + "/" + key + "_" + i + ".png";
            })
          );
        }
      }
    }
    return Promise.all(promises);
  }

  function setState(newState, durationMs = 0) {
    const wasSleeping = state === "sleep";
    state = newState;
    frameIndex = 0;
    lastFrameTime = performance.now();
    if (durationMs > 0) {
      stateEndTime = performance.now() + durationMs;
    }
    const nowSleeping = state === "sleep";
    if (wasSleeping !== nowSleeping) {
      window.petAPI.notifySleepState(nowSleeping);
    }
  }

  function pickNextIdleOrWalk() {
    const now = performance.now();
    if (now - lastInteractionTime >= SLEEP_AFTER_MS) {
      setState("sleep");
      return;
    }
    if (Math.random() < 0.55) {
      // Walk
      if (posX <= workArea.x + 24) {
        facing = 1;
      } else if (posX >= workArea.x + workArea.width - 216 - 24) {
        facing = -1;
      } else {
        facing = Math.random() < 0.5 ? 1 : -1;
      }
      setState("walk", 3200 + Math.random() * 4800);
    } else {
      // Idle
      setState("idle", 3000 + Math.random() * 4500);
    }
  }

  function drawCurrentFrame() {
    if (!loaded) return;
    const animKey = state === "fall" ? "drag" : state;
    const set = sprites[character] || sprites.ziye;
    const seq = set[animKey] || set.idle;
    const img = seq[frameIndex % seq.length];
    if (!img) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    if (state === "walk" && facing === -1) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function isOpaqueAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return false;
    const alpha = ctx.getImageData(x, y, 1, 1).data[3];
    return alpha > 15;
  }

  // Hit-testing so transparent corners pass clicks through to desktop
  window.addEventListener("mousemove", (e) => {
    if (isDragging || pointerDown) return;
    const opaque = isOpaqueAt(e.clientX, e.clientY);
    const shouldIgnore = !opaque;
    if (shouldIgnore !== ignoringMouse) {
      ignoringMouse = shouldIgnore;
      window.petAPI.setIgnoreMouse(shouldIgnore);
    }
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button === 2) {
      e.preventDefault();
      window.petAPI.showMenu();
      return;
    }
    if (e.button !== 0) return;
    if (!isOpaqueAt(e.clientX, e.clientY)) return;

    pointerDown = true;
    isDragging = false;
    downClientX = e.clientX;
    downClientY = e.clientY;
    lastInteractionTime = performance.now();
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pointerDown || isDragging) return;
    const dist = Math.hypot(e.clientX - downClientX, e.clientY - downClientY);
    if (dist > 6) {
      isDragging = true;
      canvas.classList.add("dragging");
      setState("drag");
      window.petAPI.dragStart();
    }
  });

  function finishPointer(e) {
    if (!pointerDown) return;
    pointerDown = false;
    lastInteractionTime = performance.now();
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

    if (isDragging) {
      isDragging = false;
      canvas.classList.remove("dragging");
      window.petAPI.dragEnd();
    } else {
      // Short click reaction!
      setState("click", 1300);
    }
  }

  canvas.addEventListener("pointerup", (e) => {
    if (e.button !== 0) return;
    finishPointer(e);
  });
  canvas.addEventListener("pointercancel", finishPointer);

  window.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });

  // Main process events
  window.petAPI.onSetCharacter((id) => applyCharacter(id));

  window.petAPI.onSetSleep((shouldSleep) => {
    if (shouldSleep) {
      setState("sleep");
    } else {
      lastInteractionTime = performance.now();
      setState("click", 1000);
    }
  });

  window.petAPI.onDropped((info) => {
    if (!info) return;
    posX = info.bounds.x;
    posY = info.bounds.y;
    workArea = info.workArea;
    floorY = info.floorY;
    if (posY < floorY - 4) {
      fallVy = 0;
      setState("fall");
    } else {
      posY = floorY;
      window.petAPI.move(posX, posY);
      setState("idle", 2500);
    }
  });

  window.petAPI.onResetFloor(async () => {
    const info = await window.petAPI.getBoundsAndWorkArea();
    if (info) {
      posX = info.bounds.x;
      posY = info.floorY;
      workArea = info.workArea;
      floorY = info.floorY;
    }
    if (state === "fall" || state === "drag") {
      setState("idle", 3000);
    }
  });

  // Main animation & physics loop
  let prevTick = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - prevTick) / 1000);
    prevTick = now;

    if (loaded) {
      const animKey = state === "fall" ? "drag" : state;
      const stepMs = FRAME_MS[animKey] || 200;
      if (now - lastFrameTime >= stepMs) {
        frameIndex = (frameIndex + 1) % (FRAME_COUNTS[animKey] || 1);
        lastFrameTime = now;
      }

      if (state === "walk") {
        posX += facing * WALK_SPEED * dt;
        const minX = workArea.x;
        const maxX = workArea.x + workArea.width - 216;
        if (posX <= minX) {
          posX = minX;
          facing = 1;
        } else if (posX >= maxX) {
          posX = maxX;
          facing = -1;
        }
        window.petAPI.move(posX, floorY);
        if (now >= stateEndTime) {
          pickNextIdleOrWalk();
        }
      } else if (state === "idle") {
        if (now - lastInteractionTime >= SLEEP_AFTER_MS) {
          setState("sleep");
        } else if (now >= stateEndTime) {
          pickNextIdleOrWalk();
        }
      } else if (state === "click") {
        if (now >= stateEndTime) {
          pickNextIdleOrWalk();
        }
      } else if (state === "fall") {
        fallVy += GRAVITY * dt;
        posY += fallVy * dt;
        if (posY >= floorY) {
          posY = floorY;
          fallVy = 0;
          window.petAPI.move(posX, posY);
          setState("idle", 2200);
        } else {
          window.petAPI.move(posX, posY);
        }
      }

      drawCurrentFrame();
    }

    requestAnimationFrame(tick);
  }

  async function init() {
    const saved = await window.petAPI.getCharacter();
    await loadAllSprites();
    loaded = true;
    applyCharacter(saved);
    const info = await window.petAPI.getBoundsAndWorkArea();
    if (info) {
      posX = info.bounds.x;
      posY = info.bounds.y;
      workArea = info.workArea;
      floorY = info.floorY;
    }
    drawCurrentFrame();
    console.log("RENDERER_SPRITES_LOADED:" + Object.entries(sprites).map(([c, set]) => c + "=" + Object.values(set).reduce((a, b) => a + b.length, 0)).join(","));
    prevTick = performance.now();
    requestAnimationFrame(tick);
  }

  init().catch((err) => console.error("Pet init failed:", err));
})();
