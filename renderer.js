(() => {
  const canvas = document.getElementById("pet-canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const bubble = document.getElementById("bubble");
  const bubbleText = document.getElementById("bubble-text");
  const bubbleTail = document.getElementById("bubble-tail");

  // Window layout: window 340x376, pet canvas 216x216 at bottom centre (left offset 62).
  const WIN_W = 340;
  const WIN_H = 376;
  const FOOT_PAD = 8;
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
      petting: ["唔……别突然摸头呀。", "……手挺暖和的。仅此一次哦。", "头发要被你揉乱了……", "嗯……好吧，让你摸一会儿。"],
      pout: ["干嘛戳我脸……", "唔，再戳我可要生气了。", "脸被你戳扁了啦。", "真是的，别总欺负我。"],
      dance: ["难得开心，跳一小段给你看吧♪", "跟着节奏动一动，心情会变好哦♪", "看好了，只跳这一次♪"],
      perch: ["这个窗口的视野不错。", "我就坐在这里陪你吧。", "在窗口边吹吹风，挺舒服的。"],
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
      petting: ["呀……摸头好舒服呀～", "嘿嘿，被摸头会害羞的啦……", "唔～还想再多摸一会儿～", "感觉整个人都被治愈了呢～"],
      pout: ["唔唔～不要戳我的脸颊啦！", "鼓起腮帮子抗议！", "好软对吧……才不给你戳呢～", "哼，再戳我就不理你咯～"],
      dance: ["转个圈圈～一起开心一下吧♪", "啦啦啦～跳支小舞给你打气♪", "休息一下，看我跳舞吧♪"],
      perch: ["爬到窗口上面啦～", "坐在窗口边晃晃脚丫，好惬意呀～", "我在这里看着你学习哦～"],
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
  let animMode = "rig";
  const rig = new window.PetRig();
  let lastCursorMoveTime = 0;
  let cursorScreen = null; // { x, y }
  let prevPosX = 0;
  let prevPosY = 0;
  let smoothVx = 0;
  let smoothVy = 0;
  let lastRenderTime = 0;
  let windowPerch = true;
  let desktopWindows = []; // [{id, x, y, width, height}]
  let perchedWinId = null;
  let perchedWin = null;
  let nextPerchTryAt = performance.now() + 35000 + Math.random() * 40000;

  // Head petting tracker
  let headHoverStart = 0;
  let headRubDist = 0;
  let lastHeadX = null;
  let lastPetLineAt = 0;

  // Double-click debounce
  let clickDebounceTimer = null;
  let pendingClickZone = "body";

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

  function windowLedgeY(w) {
    // Window top edge -> pet window Y so feet sit right on w.y
    return w.y - WIN_H + FOOT_PAD;
  }

  function findSurfaceUnder(x, y, maxSnapDist) {
    if (!windowPerch || !desktopWindows.length) return null;
    const petCenterX = x + WIN_W * 0.5;
    let best = null;
    let bestDist = maxSnapDist;
    for (const w of desktopWindows) {
      if (w.width < 180 || w.y < 140) continue;
      if (petCenterX >= w.x + 28 && petCenterX <= w.x + w.width - 28) {
        const ly = windowLedgeY(w);
        const dist = Math.abs(y - ly);
        if (dist <= bestDist) {
          bestDist = dist;
          best = w;
        }
      }
    }
    return best;
  }

  function clearPerch() {
    perchedWinId = null;
    perchedWin = null;
  }

  function activeFloorY() {
    return perchedWin ? windowLedgeY(perchedWin) : floorY;
  }

  function activeMinX() {
    return perchedWin ? Math.max(minWinX(), perchedWin.x + 24 - WIN_W * 0.5) : minWinX();
  }

  function activeMaxX() {
    return perchedWin ? Math.min(maxWinX(), perchedWin.x + perchedWin.width - 24 - WIN_W * 0.5) : maxWinX();
  }

  function pickNextIdleOrWalk() {
    const now = performance.now();
    if (now - lastInteractionTime >= SLEEP_AFTER_MS) {
      setState("sleep");
      return;
    }
    // When perched on a window: mix walking along edge, sitting with dangling legs, or hopping down
    if (perchedWin) {
      const roll = Math.random();
      if (roll < 0.48) {
        setState("sit", 5000 + Math.random() * 6000);
      } else if (roll < 0.88) {
        const lo = activeMinX(), hi = activeMaxX();
        facing = posX <= lo + 20 ? 1 : (posX >= hi - 20 ? -1 : (Math.random() < 0.5 ? 1 : -1));
        setState("walk", 2400 + Math.random() * 3400);
      } else {
        clearPerch();
        fallVy = 0;
        setState("fall");
      }
      return;
    }

    // Occasionally hop onto a visible window top edge when 爬窗口 is enabled
    if (windowPerch && desktopWindows.length > 0 && now >= nextPerchTryAt) {
      nextPerchTryAt = now + 50000 + Math.random() * 45000;
      const cands = desktopWindows.filter((w) => w.width >= 220 && w.y >= 150 && w.y < workArea.y + workArea.height - 90);
      if (cands.length > 0) {
        const w = cands[Math.floor(Math.random() * cands.length)];
        perchedWinId = w.id;
        perchedWin = w;
        posX = Math.max(activeMinX(), Math.min(activeMaxX(), w.x + w.width * (0.25 + Math.random() * 0.5) - WIN_W * 0.5));
        posY = windowLedgeY(w);
        window.petAPI.move(posX, posY);
        rig.triggerLandSquish();
        setState("sit", 6000 + Math.random() * 5000);
        say(pick(lines().perch));
        return;
      }
    }

    if (Math.random() < 0.55) {
      if (posX <= minWinX() + 24) facing = 1;
      else if (posX >= maxWinX() - 24) facing = -1;
      else facing = Math.random() < 0.5 ? 1 : -1;
      setState("walk", 3200 + Math.random() * 4800);
    } else {
      setState("idle", 3000 + Math.random() * 4500);
    }
  }

  function computeLook() {
    const src = window.__petTestCursor || cursorScreen;
    if (!src) return { x: 0, y: 0 };
    const headX = posX + SIDE + PET * 0.5;
    const headY = posY + (376 - PET) + PET * 0.34;
    const dx = src.x - headX;
    const dy = src.y - headY;
    return {
      x: Math.tanh(dx / 240),
      y: Math.tanh(dy / 220),
    };
  }

  function drawCurrentFrame(nowMs) {
    if (!loaded) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (animMode === "rig" && rig.loaded) {
      rig.render(ctx, canvas.width, canvas.height, character, {
        state,
        facing,
        talking: bubbleVisible && bubble.classList.contains("show"),
      });
      return;
    }

    const animKey = state === "fall" ? "drag" : state;
    const set = sprites[character] || sprites.ziye;
    const seq = set[animKey] || set.idle;
    const img = seq[frameIndex % seq.length];
    if (!img) return;

    ctx.save();
    if (state === "walk" && facing === -1) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    if (state === "sleep" && animMode === "rig") {
      const b = Math.sin((nowMs || performance.now()) * 0.0018);
      ctx.translate(canvas.width * 0.5, canvas.height * 0.92);
      ctx.scale(1 - b * 0.008, 1 + b * 0.015);
      ctx.translate(-canvas.width * 0.5, -canvas.height * 0.92);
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
  function canvasCoordsFromClient(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  window.addEventListener("mousemove", (e) => {
    if (isDragging || pointerDown) return;
    const shouldIgnore = !isInteractiveAt(e.clientX, e.clientY);
    if (shouldIgnore !== ignoringMouse) {
      ignoringMouse = shouldIgnore;
      window.petAPI.setIgnoreMouse(shouldIgnore);
    }
    // Head petting (摸头): rubbing back & forth or hovering ~0.6s over head zone
    if (animMode === "rig" && !shouldIgnore && state !== "sleep" && state !== "drag" && state !== "fall" && state !== "dance") {
      const pt = canvasCoordsFromClient(e.clientX, e.clientY);
      const zone = rig.hitZone(character, pt.x, pt.y, canvas.width, canvas.height, state === "walk" && facing === -1);
      const now = performance.now();
      if (zone === "head" && isPetOpaqueAt(e.clientX, e.clientY)) {
        if (!headHoverStart) headHoverStart = now;
        if (lastHeadX !== null) headRubDist += Math.abs(e.clientX - lastHeadX);
        const dir = lastHeadX !== null && e.clientX !== lastHeadX ? Math.sign(e.clientX - lastHeadX) : 1;
        lastHeadX = e.clientX;
        if (headRubDist >= 38 || now - headHoverStart >= 600) {
          lastInteractionTime = now;
          rig.triggerPetPulse(dir);
          if (state !== "petting") {
            setState("petting", 1600);
          } else {
            stateEndTime = now + 1300;
          }
          if (now - lastPetLineAt > 4200) {
            lastPetLineAt = now;
            say(pick(lines().petting));
          }
          headRubDist = 0;
        }
      } else {
        headHoverStart = 0;
        headRubDist = 0;
        lastHeadX = null;
      }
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
      clearPerch();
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
      // Debounced single-click (cheek poke / body click / wake) vs double-click (dance!)
      const wasSleeping = state === "sleep";
      if (wasSleeping) {
        if (clickDebounceTimer) { clearTimeout(clickDebounceTimer); clickDebounceTimer = null; }
        rig.triggerWakeStretch();
        setState("click", 1500);
        say(pick(lines().wake));
        return;
      }
      const pt = canvasCoordsFromClient(downClientX, downClientY);
      const zone = animMode === "rig"
        ? rig.hitZone(character, pt.x, pt.y, canvas.width, canvas.height, state === "walk" && facing === -1)
        : "body";

      if (clickDebounceTimer) {
        clearTimeout(clickDebounceTimer);
        clickDebounceTimer = null;
        // Double-click -> Dance!
        setState("dance", 3600);
        rig.triggerDanceStart();
        say(pick(lines().dance));
      } else {
        pendingClickZone = zone;
        clickDebounceTimer = setTimeout(() => {
          clickDebounceTimer = null;
          if (pendingClickZone === "cheek_l" || pendingClickZone === "cheek_r") {
            const side = pendingClickZone === "cheek_l" ? -1 : 1;
            setState("pout", 2200);
            rig.triggerCheekPoke(side);
            say(pick(lines().pout));
          } else {
            setState("click", 1500);
            rig.triggerHappyBurst();
            say(pick(lines().click));
          }
        }, 230);
      }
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
    if (state !== "drag" && state !== "fall") { setState("click", durationMs || 1800); rig.triggerHappyBurst(); }
  }

  // Main process events
  window.petAPI.onSetCharacter((id) => applyCharacter(id));
  window.petAPI.onSetAnimMode((m) => {
    animMode = m === "classic" ? "classic" : "rig";
    console.log("ANIM_MODE:" + animMode);
  });
  window.petAPI.onSetWindowPerch((v) => {
    windowPerch = Boolean(v);
    if (!windowPerch && perchedWin) {
      clearPerch();
      fallVy = 0;
      setState("fall");
    }
  });
  window.petAPI.onWindowsUpdate((list) => {
    desktopWindows = Array.isArray(list) ? list : [];
    if (perchedWinId) {
      const updated = desktopWindows.find((w) => w.id === perchedWinId);
      if (!updated || updated.y < 100 || updated.width < 180) {
        // Perched window closed/minimized -> fall with gravity!
        clearPerch();
        if (state !== "drag") {
          fallVy = 0;
          setState("fall");
        }
      } else {
        perchedWin = updated;
        if (state !== "drag" && state !== "fall") {
          posY = windowLedgeY(updated);
          posX = Math.max(activeMinX(), Math.min(activeMaxX(), posX));
          window.petAPI.move(posX, posY);
        }
      }
    }
  });

  window.petAPI.onCursor((info) => {
    if (!info) return;
    cursorScreen = { x: info.x, y: info.y };
    if (state === "drag") {
      posX = info.winX;
      posY = info.winY;
    }
    lastCursorMoveTime = performance.now();
  });

  window.petAPI.onSetSleep((shouldSleep) => {
    if (shouldSleep) {
      setState("sleep");
    } else {
      const wasSleeping = state === "sleep";
      lastInteractionTime = performance.now();
      setState("click", 1000);
      if (wasSleeping) { rig.triggerWakeStretch(); say(pick(lines().wake)); }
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
    const landed = findSurfaceUnder(posX, posY, 44);
    if (landed) {
      perchedWinId = landed.id;
      perchedWin = landed;
      posY = windowLedgeY(landed);
      posX = Math.max(activeMinX(), Math.min(activeMaxX(), posX));
      window.petAPI.move(posX, posY);
      rig.triggerLandSquish();
      setState("sit", 5500);
      say(pick(lines().perch));
    } else if (posY < floorY - 4) {
      clearPerch();
      fallVy = 0;
      setState("fall");
    } else {
      clearPerch();
      posY = floorY;
      window.petAPI.move(posX, posY);
      rig.triggerLandSquish();
      setState("idle", 2500);
    }
  });

  window.petAPI.onResetFloor(async () => {
    clearPerch();
    const info = await window.petAPI.getBoundsAndWorkArea();
    if (info) {
      posX = info.bounds.x;
      posY = info.floorY;
      workArea = info.workArea;
      floorY = info.floorY;
      prevPosX = posX;
      prevPosY = posY;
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
        const minX = activeMinX();
        const maxX = activeMaxX();
        if (posX <= minX) { posX = minX; facing = 1; }
        else if (posX >= maxX) { posX = maxX; facing = -1; }
        posY = activeFloorY();
        window.petAPI.move(posX, posY);
        if (now >= stateEndTime) pickNextIdleOrWalk();
      } else if (state === "idle" || state === "sit") {
        if (now - lastInteractionTime >= SLEEP_AFTER_MS) {
          setState("sleep");
        } else if (now >= stateEndTime) {
          pickNextIdleOrWalk();
        }
      } else if (state === "click" || state === "petting" || state === "pout" || state === "dance") {
        if (now >= stateEndTime) pickNextIdleOrWalk();
      } else if (state === "fall") {
        const oldY = posY;
        fallVy += GRAVITY * dt;
        posY += fallVy * dt;
        // Check if falling across a visible window's top edge
        let hitWin = null;
        if (windowPerch && desktopWindows.length) {
          const petCenterX = posX + WIN_W * 0.5;
          for (const w of desktopWindows) {
            if (w.width < 180 || w.y < 140) continue;
            if (petCenterX >= w.x + 28 && petCenterX <= w.x + w.width - 28) {
              const ly = windowLedgeY(w);
              if (oldY <= ly + 6 && posY >= ly) { hitWin = w; break; }
            }
          }
        }
        if (hitWin) {
          perchedWinId = hitWin.id;
          perchedWin = hitWin;
          posY = windowLedgeY(hitWin);
          fallVy = 0;
          window.petAPI.move(posX, posY);
          rig.triggerLandSquish();
          setState("sit", 5500);
        } else if (posY >= floorY) {
          clearPerch();
          posY = floorY;
          fallVy = 0;
          window.petAPI.move(posX, posY);
          rig.triggerLandSquish();
          setState("idle", 2200);
        } else {
          window.petAPI.move(posX, posY);
        }
      }

      const rawVx = dt > 0.001 ? (posX - prevPosX) / dt : 0;
      const rawVy = dt > 0.001 ? (posY - prevPosY) / dt : 0;
      prevPosX = posX;
      prevPosY = posY;
      const kv = 1 - Math.exp(-14 * dt);
      smoothVx += (rawVx - smoothVx) * kv;
      smoothVy += (rawVy - smoothVy) * kv;

      const talking = bubbleVisible && bubble.classList.contains("show");
      const active = (state !== "idle" && state !== "sleep") || talking || (now - lastCursorMoveTime < 1500) || rig.particles.length > 0;
      const minFrameMs = active ? 15 : 33;

      if (animMode === "rig" && rig.loaded) {
        const look = computeLook();
        const idleMs = now - lastInteractionTime;
        const drowsy = state === "idle" && idleMs > SLEEP_AFTER_MS - 10000;
        rig.update(dt, {
          state,
          facing,
          vx: state === "walk" ? facing * WALK_SPEED : smoothVx,
          vy: smoothVy,
          talking,
          lookX: look.x,
          lookY: look.y,
          drowsy,
        });
      }

      if (now - lastRenderTime >= minFrameMs) {
        lastRenderTime = now;
        drawCurrentFrame(now);
      }
      positionBubble();
    }

    requestAnimationFrame(tick);
  }

  async function init() {
    const [saved, savedMode, savedPerch] = await Promise.all([
      window.petAPI.getCharacter(),
      window.petAPI.getAnimMode(),
      window.petAPI.getWindowPerch(),
    ]);
    animMode = savedMode === "classic" ? "classic" : "rig";
    windowPerch = savedPerch !== false;
    await Promise.all([loadAllSprites(), rig.loadAll()]);
    console.log("RIG_LOADED:ziye+baijing,mode=" + animMode);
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

  window.__petDebug = { setState, rig, triggerCheekPoke: (s) => { setState("pout", 2200); rig.triggerCheekPoke(s); say(pick(lines().pout)); }, triggerPet: () => { setState("petting", 1800); rig.triggerPetPulse(1); say(pick(lines().petting)); }, triggerDance: () => { setState("dance", 3600); rig.triggerDanceStart(); say(pick(lines().dance)); }, triggerWake: () => { rig.triggerWakeStretch(); setState("click", 1400); say(pick(lines().wake)); }, getState: () => ({ state, perchedWinId, posX, posY, windowPerch }) };
  init().catch((err) => console.error("Pet init failed:", err));
})();
