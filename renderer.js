(() => {
  const canvas = document.getElementById("pet-canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const bubble = document.getElementById("bubble");
  const bubbleText = document.getElementById("bubble-text");
  const bubbleTail = document.getElementById("bubble-tail");

  // Window layout: window 340x376, pet canvas 216x216 at bottom centre (left offset 62).
  const WIN_W = 340;
  const PET = 216;
  const SIDE = (WIN_W - PET) / 2;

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

  // ---------- lines (Simplified Chinese) ----------
  const LINES = {
    ziye: {
      click: [
        "嗯？有什么事吗？",
        "我在呢。",
        "别闹，头发要乱了。",
        "今天也辛苦了。",
        "有空的话，看看书吧。",
        "怎么了？需要我陪你一会儿吗？",
        "唔……突然戳我做什么。",
        "保持专注，事情会一件件做好的。",
        "累了就歇一会儿，没关系。",
        "我会一直在这里的。",
      ],
      idle: [
        "窗外的风挺舒服的。",
        "慢慢来，不用着急。",
        "记得坐直，别驼背。",
        "今天的计划完成了吗？",
        "安静的时候，最适合思考。",
        "工作再忙，也别忘了照顾自己。",
        "一步一步来，总会走到的。",
        "偶尔发发呆，也挺好。",
      ],
      wake: [
        "嗯……我醒了。",
        "刚才睡着了吗？",
        "早上好……啊，你回来了。",
        "睡了一会儿，精神多了。",
      ],
      drag: ["呀，要带我去哪儿？", "放我下来吧。", "轻一点。"],
      morning: ["早上好。新的一天，稳稳地开始吧。", "早安，今天也按自己的节奏来。"],
      noon: ["中午了，记得吃午饭。", "午安，休息一下再继续吧。"],
      evening: ["晚上好。今天辛苦了。", "晚上了，吃过饭了吗？"],
      night: ["夜深了，早点睡吧，明天还有事要做。", "已经很晚了，该休息了。"],
    },
    baijing: {
      click: [
        "呀～你来啦！",
        "嘿嘿，被你发现了～",
        "今天也要开开心心的哦。",
        "要不要一起休息一下？",
        "我在这里陪着你呢～",
        "唔，好痒呀～",
        "今天也要元气满满哦～",
        "加油加油，你可以的！",
        "累了的话，就看看我吧～",
        "谢谢你来看我～",
      ],
      idle: [
        "今天的云好像棉花糖呀～",
        "慢慢来，不着急哦。",
        "要不要伸个懒腰？",
        "小雏菊今天也很可爱呢～",
        "休息一下眼睛吧～",
        "每一点努力都会有回报的～",
        "我在旁边静静陪着你～",
        "记得对自己好一点哦。",
      ],
      wake: [
        "唔……我醒啦～",
        "呼，睡得好香呀。",
        "咦，我刚才睡着了吗？",
        "醒啦醒啦～你找我吗？",
      ],
      drag: ["哇～飞起来啦！", "要带我去哪里呀？", "轻一点哦～"],
      morning: ["早上好呀～今天也一起加油吧！", "早安～吃早饭了吗？"],
      noon: ["中午好～记得吃午饭、休息一下哦。", "午安～眯一会儿再继续吧。"],
      evening: ["晚上好～今天辛苦啦。", "傍晚好～忙了一天，放松一下吧。"],
      night: ["夜深啦～早点睡觉，明天才有精神哦。", "已经很晚了呢，快去休息吧～"],
    },
  };

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }
  function lines() {
    return LINES[character] || LINES.ziye;
  }
  function periodOf(h) {
    if (h >= 5 && h < 11) return "morning";
    if (h >= 11 && h < 14) return "noon";
    if (h >= 14 && h < 23) return "evening";
    return "night";
  }

  // ---------- bubble ----------
  const BUBBLE_MS = 5000;
  let bubbleTimer = null;
  let bubbleHideTimer = null;
  let bubbleVisible = false;

  function positionBubble() {
    if (!bubbleVisible) return;
    const bw = bubble.offsetWidth;
    const bh = bubble.offsetHeight;
    const petCentreScreen = posX + SIDE + PET / 2;
    let leftScreen = petCentreScreen - bw / 2;
    const minL = workArea.x + 4;
    const maxL = workArea.x + workArea.width - bw - 4;
    leftScreen = Math.max(minL, Math.min(leftScreen, maxL));
    let left = leftScreen - posX;
    // keep inside the window too
    left = Math.max(2, Math.min(left, WIN_W - bw - 2));
    // place above the pet's head; the head starts around y=18 inside the 216 canvas
    const canvasTop = 376 - PET;
    let top = canvasTop + 14 - bh - 10;
    if (top < 2) top = 2;
    bubble.style.left = Math.round(left) + "px";
    bubble.style.top = Math.round(top) + "px";
    let tailX = petCentreScreen - posX - left;
    tailX = Math.max(16, Math.min(tailX, bw - 16));
    bubbleTail.style.left = Math.round(tailX) + "px";
  }

  function say(text) {
    if (!text) return;
    bubble.classList.remove("ziye", "baijing");
    bubble.classList.add(character === "baijing" ? "baijing" : "ziye");
    bubbleText.textContent = text;
    bubbleVisible = true;
    bubble.classList.add("show");
    positionBubble();
    clearTimeout(bubbleTimer);
    clearTimeout(bubbleHideTimer);
    bubbleTimer = setTimeout(hideBubble, BUBBLE_MS);
    console.log("SAY:" + character + ":" + text);
  }

  function hideBubble() {
    bubble.classList.remove("show");
    bubbleHideTimer = setTimeout(() => {
      bubbleVisible = false;
    }, 250);
  }

  bubble.addEventListener("pointerdown", (e) => {
    if (e.button === 2) {
      window.petAPI.showMenu();
      return;
    }
    hideBubble();
  });

  function applyCharacter(id) {
    if (!CHARACTERS[id]) id = "ziye";
    character = id;
    FRAME_COUNTS = CHARACTERS[id].counts;
    FRAME_MS = CHARACTERS[id].ms;
    frameIndex = 0;
    lastFrameTime = performance.now();
    drawCurrentFrame();
    if (bubbleVisible) {
      bubble.classList.remove("ziye", "baijing");
      bubble.classList.add(character === "baijing" ? "baijing" : "ziye");
    }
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

  // Position & physics (posX/posY = window position)
  let posX = 0;
  let posY = 0;
  let workArea = { x: 0, y: 0, width: 1280, height: 720 };
  let floorY = 500;
  let fallVy = 0;
  const WALK_SPEED = 62; // px/sec
  const GRAVITY = 1550; // px/sec^2

  function minWinX() { return workArea.x - SIDE; }
  function maxWinX() { return workArea.x + workArea.width - WIN_W + SIDE; }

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
      if (posX <= minWinX() + 24) {
        facing = 1;
      } else if (posX >= maxWinX() - 24) {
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

  function isPetOpaqueAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return false;
    const alpha = ctx.getImageData(x, y, 1, 1).data[3];
    return alpha > 15;
  }

  function isOverBubble(clientX, clientY) {
    if (!bubbleVisible || !bubble.classList.contains("show")) return false;
    const r = bubble.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top - 2 && clientY <= r.bottom + 9;
  }

  function isInteractiveAt(clientX, clientY) {
    return isPetOpaqueAt(clientX, clientY) || isOverBubble(clientX, clientY);
  }

  // Hit-testing so transparent areas pass clicks through to desktop
  window.addEventListener("mousemove", (e) => {
    if (isDragging || pointerDown) return;
    const shouldIgnore = !isInteractiveAt(e.clientX, e.clientY);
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
    if (!isPetOpaqueAt(e.clientX, e.clientY)) return;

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
      const wasSleeping = state === "sleep";
      setState("click", 1300);
      say(wasSleeping ? pick(lines().wake) : pick(lines().click));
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

  // Wake her up (if sleeping) and play the happy reaction.
  function wakeAndReact(durationMs) {
    lastInteractionTime = performance.now();
    if (state !== "drag" && state !== "fall") setState("click", durationMs || 1800);
  }

  // Main process events
  window.petAPI.onSetCharacter((id) => applyCharacter(id));

  window.petAPI.onSetSleep((shouldSleep) => {
    if (shouldSleep) {
      setState("sleep");
    } else {
      const wasSleeping = state === "sleep";
      lastInteractionTime = performance.now();
      setState("click", 1000);
      if (wasSleeping) say(pick(lines().wake));
    }
  });

  window.petAPI.onRemind((info) => {
    if (!info) return;
    if (info.kind === "random") {
      if (state === "sleep" || state === "drag" || state === "fall") return;
      say(pick(lines().idle));
      return;
    }
    wakeAndReact(2000);
    say(info.text);
  });

  window.petAPI.onSayRandom(() => {
    const wasSleeping = state === "sleep";
    wakeAndReact(1600);
    if (wasSleeping) {
      say(pick(lines().wake));
    } else if (Math.random() < 0.35) {
      say(pick(lines()[periodOf(new Date().getHours())]));
    } else {
      say(pick(lines().click.concat(lines().idle)));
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
        const minX = minWinX();
        const maxX = maxWinX();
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
      positionBubble();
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
    // greeting shortly after startup
    setTimeout(() => {
      if (state !== "sleep") say(pick(lines()[periodOf(new Date().getHours())]));
    }, 1500);
  }

  init().catch((err) => console.error("Pet init failed:", err));
})();
