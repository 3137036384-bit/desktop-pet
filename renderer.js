(() => {
  const canvas = document.getElementById("pet-canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const bubble = document.getElementById("bubble");
  const bubbleText = document.getElementById("bubble-text");
  const bubbleTail = document.getElementById("bubble-tail");
  const debugHud = document.getElementById("debug-hud");

  const WIN_W = 340;
  const WIN_H = 376;
  const PET = 216;
  const SIDE = (WIN_W - PET) / 2;
  const FOOT_PAD = 8;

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
  let FRAME_COUNTS = CHARACTERS.ziye.counts;
  let FRAME_MS = CHARACTERS.ziye.ms;

  const LINES = {
    ziye: {
      click: [
        "嗯？有什么事吗？", "我在呢。", "别闹，头发要乱了。", "今天也辛苦了。",
        "有空的话，看看书吧。", "怎么了？需要我陪你一会儿吗？", "唔……突然戳我做什么。",
        "保持专注，事情会一件件做好的。", "累了就歇一会儿，没关系。", "我会一直在这里的。",
      ],
      idle: [
        "窗外的风挺舒服的。", "慢慢来，不用着急。", "记得坐直，别驼背。", "今天的计划完成了吗？",
        "安静的时候，最适合思考。", "工作再忙，也别忘了照顾自己。", "一步一步来，总会走到的。", "偶尔发发呆，也挺好。",
      ],
      wake: ["嗯……我醒了。", "刚才睡着了吗？", "早上好……啊，你回来了。", "睡了一会儿，精神多了。"],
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
        "呀～你来啦！", "嘿嘿，被你发现了～", "今天也要开开心心的哦。", "要不要一起休息一下？",
        "我在这里陪着你呢～", "唔，好痒呀～", "今天也要元气满满哦～", "加油加油，你可以的！",
        "累了的话，就看看我吧～", "谢谢你来看我～",
      ],
      idle: [
        "今天的云好像棉花糖呀～", "慢慢来，不着急哦。", "要不要伸个懒腰？", "小雏菊今天也很可爱呢～",
        "休息一下眼睛吧～", "每一点努力都会有回报的～", "我在旁边静静陪着你～", "记得对自己好一点哦。",
      ],
      wake: ["唔……我醒啦～", "呼，睡得好香呀。", "咦，我刚才睡着了吗？", "醒啦醒啦～你找我吗？"],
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

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const lines = () => LINES[character] || LINES.ziye;
  function periodOf(h) {
    if (h >= 5 && h < 11) return "morning";
    if (h >= 11 && h < 17) return "noon";
    if (h >= 17 && h < 23) return "evening";
    return "night";
  }

  // ---- Bubble (with dirty-flag layout caching!) ----
  const BUBBLE_MS = 5000;
  let bubbleTimer = null;
  let bubbleHideTimer = null;
  let bubbleVisible = false;
  let bubbleDirty = false;

  function markBubbleDirty() {
    if (bubbleVisible) bubbleDirty = true;
  }

  function positionBubble() {
    if (!bubbleVisible || !bubbleDirty) return;
    bubbleDirty = false;
    const bw = bubble.offsetWidth;
    const bh = bubble.offsetHeight;
    if (!bw || !bh) return;
    const petCentreScreen = posX + SIDE + PET / 2;
    const minLeftScreen = workArea.x + 6;
    const maxLeftScreen = workArea.x + workArea.width - bw - 6;
    let leftScreen = petCentreScreen - bw / 2;
    leftScreen = Math.max(minLeftScreen, Math.min(leftScreen, maxLeftScreen));
    let left = leftScreen - posX;
    left = Math.max(4, Math.min(left, WIN_W - bw - 4));
    const top = Math.max(4, 150 - bh);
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
    bubbleDirty = true;
    bubble.classList.add("show");
    positionBubble();
    clearTimeout(bubbleTimer);
    clearTimeout(bubbleHideTimer);
    bubbleTimer = setTimeout(hideBubble, BUBBLE_MS);
    console.log("SAY:" + character + ":" + text);
  }

  function hideBubble() {
    bubble.classList.remove("show");
    bubbleHideTimer = setTimeout(() => { bubbleVisible = false; bubbleDirty = false; }, 250);
  }

  bubble.addEventListener("pointerdown", (e) => {
    if (e.button === 2) { window.petAPI.showMenu(); return; }
    hideBubble();
  });

  // ---- Lazy Asset Cache (load only active character + mode; fallback cleanly on failure) ----
  const sprites = {};       // charId -> { idle: [], walk: [], ... }
  const classicState = { ziye: "unloaded", baijing: "unloaded" };
  const classicPending = {};
  const RT = window.PetRuntime;
  const rig = new window.PetRig();
  // v2.2.3: RNG / debug seed are configured in init() (debug mode + PET_SEED); normal runs stay random.
  const bc = new window.BehaviorController();
  let debugSeedInfo = { debug: false, seed: null, seeded: false };

  async function loadClassicCharacter(cid) {
    if (classicState[cid] === "ready") return true;
    if (classicPending[cid]) return classicPending[cid];
    const cfg = CHARACTERS[cid];
    if (!cfg) return false;
    classicState[cid] = "loading";
    classicPending[cid] = (async () => {
      try {
        const set = {};
        const tasks = [];
        for (const [key, count] of Object.entries(cfg.counts)) {
          set[key] = new Array(count);
          for (let i = 0; i < count; i++) {
            tasks.push(
              new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => { set[key][i] = img; resolve(); };
                img.onerror = () => reject(new Error("sprite failed: " + cfg.dir + "/" + key + "_" + i));
                img.src = cfg.dir + "/" + key + "_" + i + ".png";
              })
            );
          }
        }
        await Promise.all(tasks);
        sprites[cid] = set;
        classicState[cid] = "ready";
        const total = Object.values(cfg.counts).reduce((a, b) => a + b, 0);
        console.log("CLASSIC_CHAR_LOADED:" + cid + ":" + total);
        return true;
      } catch (err) {
        classicState[cid] = "error";
        console.warn("Classic load failed for " + cid + ":", err.message);
        return false;
      } finally {
        delete classicPending[cid];
      }
    })();
    return classicPending[cid];
  }

  let animMode = "rig";
  let loaded = false;
  let charSwitchToken = 0;
  const switchGate = RT.createSwitchGate("ziye");

  async function ensureCharacterAssets(cid, mode) {
    if (mode === "rig") {
      const ok = await rig.loadCharacter(cid);
      if (ok) return true;
      console.warn("Falling back to classic sprites for " + cid);
      return loadClassicCharacter(cid);
    } else {
      const ok = await loadClassicCharacter(cid);
      if (ok) return true;
      return rig.loadCharacter(cid);
    }
  }

  // ---- Preferences & State ----
  const SLEEP_AFTER_MS = 60 * 1000;
  let prefs = { activityFreq: "medium", gazeMode: "mouse", quietMode: false, particles: true, windowPerch: true };
  let facing = 1;
  let frameIndex = 0;
  let lastFrameTime = performance.now();
  let lastInteractionTime = performance.now();
  let walkEndTime = 0;

  let posX = 0, posY = 0, prevPosX = 0, prevPosY = 0;
  let smoothVx = 0, smoothVy = 0;
  let workArea = { x: 0, y: 0, width: 1280, height: 720 };
  let floorY = 500;
  let fallVy = 0;
  const WALK_SPEED = 60;
  const GRAVITY = 1550;

  // Throttled petAPI.move IPC (drag stays immediate; walk/fall coalesced by threshold & interval)
  let lastSentX = -99999, lastSentY = -99999, lastSentAt = 0;
  let moveIpcCount = 0;
  function sendMove(x, y, immediate = false) {
    const rx = Math.round(x), ry = Math.round(y);
    const now = performance.now();
    if (!immediate) {
      if (Math.abs(rx - lastSentX) < 2 && Math.abs(ry - lastSentY) < 2) return;
      if (now - lastSentAt < 36) return;
    } else {
      if (rx === lastSentX && ry === lastSentY) return;
    }
    lastSentX = rx; lastSentY = ry; lastSentAt = now;
    moveIpcCount++;
    window.petAPI.move(rx, ry);
    markBubbleDirty();
  }

  // Window perching state
  let desktopWindows = [];
  let perchedWinId = null;
  let perchedWin = null;
  let nextPerchTryAt = performance.now() + 45000 + Math.random() * 45000;

  const minWinX = () => workArea.x - SIDE;
  const maxWinX = () => workArea.x + workArea.width - WIN_W + SIDE;
  const windowLedgeY = (w) => w.y - WIN_H + FOOT_PAD;
  const activeFloorY = () => (perchedWin ? windowLedgeY(perchedWin) : floorY);
  const activeMinX = () => (perchedWin ? Math.max(minWinX(), perchedWin.x + 24 - WIN_W * 0.5) : minWinX());
  const activeMaxX = () => (perchedWin ? Math.min(maxWinX(), perchedWin.x + perchedWin.width - 24 - WIN_W * 0.5) : maxWinX());

  function clearPerch() { perchedWinId = null; perchedWin = null; }

  function findSurfaceUnder(x, y, maxSnapDist) {
    if (!prefs.windowPerch || !desktopWindows.length) return null;
    const petCenterX = x + WIN_W * 0.5;
    let best = null, bestDist = maxSnapDist;
    for (const w of desktopWindows) {
      if (w.width < 180 || w.y < 140) continue;
      if (petCenterX >= w.x + 28 && petCenterX <= w.x + w.width - 28) {
        const dist = Math.abs(y - windowLedgeY(w));
        if (dist <= bestDist) { bestDist = dist; best = w; }
      }
    }
    return best;
  }

  // Reset frame timestamps & physics accumulators on wake / visibilitychange / focus regain
  let prevTick = performance.now();
  let behAccumDt = 0;
  let rigAccumDt = 0;
  function resetFrameClock() {
    prevTick = performance.now();
    behAccumDt = 0;
    rigAccumDt = 0;
    rig.resetAccumulator();
    if (sleepTickTimer !== null) { clearTimeout(sleepTickTimer); sleepTickTimer = null; scheduleNextTick(false); }
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) resetFrameClock();
  });
  window.addEventListener("focus", resetFrameClock);

  // Locomotion transition helper (tracks sitSource & keeps main process sleep notification in sync)
  function setLocomotion(next, durationMs = 0, sitSource = null) {
    const wasSleeping = bc.locomotion === "sleep";
    const resolvedSitSrc = next === "sit" ? (sitSource || (perchedWin ? "perch" : "autonomous")) : "none";
    bc.setLocomotion(next, { sitSource: resolvedSitSrc });
    frameIndex = 0;
    lastFrameTime = performance.now();
    if (next === "walk" && durationMs > 0) walkEndTime = performance.now() + durationMs;
    else if (next !== "walk") walkEndTime = 0;
    const nowSleeping = bc.locomotion === "sleep";
    if (wasSleeping !== nowSleeping) {
      window.petAPI.notifySleepState(nowSleeping);
      if (!nowSleeping) resetFrameClock();
    }
  }

  // ---- Cursor & Cached Hit-Testing ----
  let pointerDown = false, isDragging = false, downClientX = 0, downClientY = 0, ignoringMouse = false;
  let cursorScreen = null, lastCursorMoveTime = 0;
  let headHoverStart = 0, headRubDist = 0, lastHeadX = null, lastPetLineAt = 0;
  let clickDebounceTimer = null, pendingClickZone = "body";

  let renderSeq = 0;
  let hitTestReads = 0;
  const hitCache = { clientX: -99999, clientY: -99999, renderSeq: -1, opaque: false };
  function invalidateHitCache() { hitCache.renderSeq = -1; }

  // Character switch with full state cleanup & race-free monotonic token
  async function applyCharacter(id) {
    if (!CHARACTERS[id]) id = "ziye";
    const token = switchGate.begin();
    charSwitchToken = token;

    // Load new character assets first while keeping current character visible (no blank flash!)
    await ensureCharacterAssets(id, animMode);
    if (!switchGate.isCurrent(token)) return; // superseded by a newer rapid switch

    const wasSleeping = bc.locomotion === "sleep";
    if (clickDebounceTimer) { clearTimeout(clickDebounceTimer); clickDebounceTimer = null; }
    headHoverStart = 0; headRubDist = 0; lastHeadX = null;
    walkEndTime = 0;

    if (!switchGate.commit(token, id)) return;
    character = id;
    FRAME_COUNTS = CHARACTERS[id].counts;
    FRAME_MS = CHARACTERS[id].ms;
    frameIndex = 0;
    lastFrameTime = performance.now();
    lastInteractionTime = performance.now();

    // Complete runtime cleanup: cancel old overlays/behaviors/timers/particles/springs/gaze/blink
    bc.resetForCharacterSwitch(id, Boolean(perchedWin));
    rig.resetState({ perched: Boolean(perchedWin) });
    if (wasSleeping) window.petAPI.notifySleepState(false);
    resetFrameClock();

    loaded = true;
    invalidateHitCache();
    drawCurrentFrame();
    if (bubbleVisible) {
      bubble.classList.remove("ziye", "baijing");
      bubble.classList.add(character === "baijing" ? "baijing" : "ziye");
      markBubbleDirty();
    }
    console.log("CHARACTER_ACTIVE:" + id);
  }

  function computeLook() {
    const src = window.__petTestCursor || cursorScreen;
    if (!src) return { x: 0, y: 0, fresh: false };
    const headX = posX + SIDE + PET * 0.5;
    const headY = posY + (WIN_H - PET) + PET * 0.34;
    const mouseHoldMs = ((bc.getPersonality(character).gaze || {}).mouseHold || 2.6) * 1000;
    const fresh = Boolean(window.__petTestCursor) || (performance.now() - lastCursorMoveTime < mouseHoldMs);
    return { x: Math.tanh((src.x - headX) / 240), y: Math.tanh((src.y - headY) / 220), fresh };
  }

  function drawCurrentFrame() {
    if (!loaded) return;
    renderSeq++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (animMode === "rig" && rig.isReady(character)) {
      rig.render(ctx, canvas.width, canvas.height, character, {
        locomotion: bc.locomotion,
        facing,
        talking: bubbleVisible && bubble.classList.contains("show"),
      });
      return;
    }

    const set = sprites[character];
    if (!set) return;
    const animKey = bc.locomotion === "fall" ? "drag" : (bc.overlay === "happy" || bc.overlay === "dance" ? "click" : (set[bc.locomotion] ? bc.locomotion : "idle"));
    const seq = set[animKey] || set.idle;
    const img = seq[frameIndex % seq.length];
    if (!img) return;
    ctx.save();
    if (bc.locomotion === "walk" && facing === -1) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function isPetOpaqueAt(clientX, clientY) {
    if (
      hitCache.renderSeq === renderSeq &&
      hitCache.clientX === clientX &&
      hitCache.clientY === clientY
    ) {
      return hitCache.opaque;
    }
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * canvas.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * canvas.height);
    let opaque = false;
    if (x >= 0 && y >= 0 && x < canvas.width && y < canvas.height) {
      hitTestReads++;
      opaque = ctx.getImageData(x, y, 1, 1).data[3] > 15;
    }
    hitCache.clientX = clientX;
    hitCache.clientY = clientY;
    hitCache.renderSeq = renderSeq;
    hitCache.opaque = opaque;
    return opaque;
  }

  function isOverBubble(clientX, clientY) {
    if (!bubbleVisible || !bubble.classList.contains("show")) return false;
    const r = bubble.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top - 2 && clientY <= r.bottom + 9;
  }

  function canvasCoordsFromClient(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { x: ((clientX - rect.left) / rect.width) * canvas.width, y: ((clientY - rect.top) / rect.height) * canvas.height };
  }

  // ---- Unified Interaction Feedback Entry (v2.2.2 Section 一.2) ----
  // Ensures overlay, particles, bubble and sound hook always stay 100% consistent:
  // - started / replaced -> trigger bound effect + bubble + sound hook
  // - continued          -> only tactile petPulse for "petting" (with bubble cooldown); no duplicate burst/bubble for others
  // - rejected / ignored -> NO bound effect, NO bubble, NO sound
  const feedbackStats = { started: 0, continued: 0, replaced: 0, rejected: 0, ignored: 0, effectsFired: 0, bubblesFired: 0 };

  function playInteractionEffect(type, options = {}) {
    feedbackStats.effectsFired++;
    if (type === "petting") {
      rig.triggerPetPulse(options.dir !== undefined ? options.dir : 1, (bc.getPersonality(character).feedback || {}).pet || 1);
    } else if (type === "pout") {
      rig.triggerCheekPoke(options.side !== undefined ? options.side : -1, (bc.getPersonality(character).feedback || {}).poke || 1);
    } else if (type === "happy") {
      const pc = bc.getPersonality(character);
      const scale = options.scale !== undefined ? options.scale : (pc.happyScale || 1) * ((pc.feedback && pc.feedback.happy) || 1);
      rig.triggerHappyBurst(scale);
    } else if (type === "dance") {
      rig.triggerDanceStart();
    } else if (type === "wake") {
      rig.triggerWakeStretch();
    }
  }

  function showInteractionBubble(type, options = {}) {
    if (options.silent) return;
    const now = performance.now();
    if (type === "petting") {
      if (!options.forceBubble && now - lastPetLineAt <= 4200) return;
      lastPetLineAt = now;
      say(options.text || pick(lines().petting));
      feedbackStats.bubblesFired++;
      return;
    }
    const text = options.text || (
      type === "pout" ? pick(lines().pout) :
      type === "dance" ? pick(lines().dance) :
      type === "wake" ? pick(lines().wake) :
      type === "happy" ? pick(lines().click) : null
    );
    if (text) {
      say(text);
      feedbackStats.bubblesFired++;
    }
  }

  function playInteractionSound(_type, _options = {}) {
    // Sound disabled by default per user plan; single hook prevents duplicate triggers if enabled later
  }

  function handleInteractionFeedback(type, options = {}) {
    const timing = {
      petting: [0.22, 1.35, 0.45],
      shy:     [0.26, 1.50, 0.40],
      pout:    [0.18, 1.85, 0.40],
      happy:   [0.20, 1.25, 0.38],
      dance:   [0.20, 3.20, 0.45],
      wake:    [0.18, 1.00, 0.35],
      surprised: [0.11, 1.00, 0.36],
    }[type] || [0.22, 1.40, 0.38];

    const enterSec = options.enterSec !== undefined ? options.enterSec : timing[0];
    const loopSec  = options.loopSec  !== undefined ? options.loopSec  : timing[1];
    const exitSec  = options.exitSec  !== undefined ? options.exitSec  : timing[2];
    const force    = Boolean(options.force);

    const result = bc.triggerOverlay(type, enterSec, loopSec, exitSec, force);
    if (result.status in feedbackStats) feedbackStats[result.status]++;

    const fx = RT.interactionSideEffects(result, type);
    if (fx.effect) playInteractionEffect(type, options);
    if (fx.bubble) showInteractionBubble(type, options);
    if (fx.sound) playInteractionSound(type, options);
    return result;
  }

  // ---- Interactions (overlay sits orthogonally on top of locomotion; autonomous ground sit smoothly stands up!) ----
  window.addEventListener("mousemove", (e) => {
    if (isDragging || pointerDown) return;
    // Compute isPetOpaqueAt ONCE per mousemove and reuse!
    const opaque = isPetOpaqueAt(e.clientX, e.clientY);
    const shouldIgnore = !(opaque || isOverBubble(e.clientX, e.clientY));
    if (shouldIgnore !== ignoringMouse) {
      ignoringMouse = shouldIgnore;
      window.petAPI.setIgnoreMouse(shouldIgnore);
    }
    if (animMode === "rig" && opaque && bc.locomotion !== "sleep" && bc.locomotion !== "drag" && bc.locomotion !== "fall" && bc.overlay !== "dance") {
      const pt = canvasCoordsFromClient(e.clientX, e.clientY);
      const zone = rig.hitZone(character, pt.x, pt.y, canvas.width, canvas.height, bc.locomotion === "walk" && facing === -1);
      const now = performance.now();
      if (zone === "head") {
        if (!headHoverStart) headHoverStart = now;
        if (lastHeadX !== null) headRubDist += Math.abs(e.clientX - lastHeadX);
        const dir = lastHeadX !== null && e.clientX !== lastHeadX ? Math.sign(e.clientX - lastHeadX) : 1;
        lastHeadX = e.clientX;
        if (headRubDist >= 38 || now - headHoverStart >= 600) {
          lastInteractionTime = now;
          bc.noteUserInteraction(handleAutonomousAction);
          handleInteractionFeedback("petting", { dir });
          headRubDist = 0;
        }
      } else {
        headHoverStart = 0; headRubDist = 0; lastHeadX = null;
      }
    }
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button === 2) { e.preventDefault(); window.petAPI.showMenu(); return; }
    if (e.button !== 0 || !isPetOpaqueAt(e.clientX, e.clientY)) return;
    pointerDown = true; isDragging = false;
    downClientX = e.clientX; downClientY = e.clientY;
    lastInteractionTime = performance.now();
    bc.noteUserInteraction(handleAutonomousAction);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pointerDown || isDragging) return;
    if (Math.hypot(e.clientX - downClientX, e.clientY - downClientY) > 6) {
      isDragging = true;
      canvas.classList.add("dragging");
      clearPerch();
      setLocomotion("drag");
      window.petAPI.dragStart();
    }
  });

  function finishPointer(e) {
    if (!pointerDown) return;
    pointerDown = false;
    lastInteractionTime = performance.now();
    bc.noteUserInteraction(handleAutonomousAction);
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

    if (isDragging) {
      isDragging = false;
      canvas.classList.remove("dragging");
      window.petAPI.dragEnd();
      return;
    }

    if (bc.locomotion === "sleep") {
      if (clickDebounceTimer) { clearTimeout(clickDebounceTimer); clickDebounceTimer = null; }
      setLocomotion(perchedWin ? "sit" : "idle", 0, perchedWin ? "perch" : "none");
      handleInteractionFeedback("wake", { force: true });
      return;
    }

    const pt = canvasCoordsFromClient(downClientX, downClientY);
    const zone = animMode === "rig" && rig.isReady(character)
      ? rig.hitZone(character, pt.x, pt.y, canvas.width, canvas.height, bc.locomotion === "walk" && facing === -1)
      : "body";

    if (clickDebounceTimer) {
      clearTimeout(clickDebounceTimer);
      clickDebounceTimer = null;
      // Double-click -> dance (composes with idle or perched sit)
      handleInteractionFeedback("dance");
    } else {
      pendingClickZone = zone;
      clickDebounceTimer = setTimeout(() => {
        clickDebounceTimer = null;
        if (pendingClickZone === "cheek_l" || pendingClickZone === "cheek_r") {
          const side = pendingClickZone === "cheek_l" ? -1 : 1;
          handleInteractionFeedback("pout", { side });
        } else {
          handleInteractionFeedback("happy");
        }
      }, 230);
    }
  }

  canvas.addEventListener("pointerup", (e) => { if (e.button === 0) finishPointer(e); });
  canvas.addEventListener("pointercancel", finishPointer);
  window.addEventListener("contextmenu", (e) => e.preventDefault());

  // Dev debug HUD toggle: Ctrl+Shift+D
  let debugVisible = false;
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "d") {
      debugVisible = !debugVisible;
      if (debugHud) debugHud.style.display = debugVisible ? "block" : "none";
    }
  });

  function wakeAndReact() {
    lastInteractionTime = performance.now();
    bc.noteUserInteraction(handleAutonomousAction);
    if (bc.locomotion === "sleep") {
      setLocomotion(perchedWin ? "sit" : "idle", 0, perchedWin ? "perch" : "none");
      rig.triggerWakeStretch();
    }
    if (bc.locomotion !== "drag" && bc.locomotion !== "fall") {
      handleInteractionFeedback("happy", { loopSec: 1.5, exitSec: 0.4, silent: true });
    }
  }

  // ---- Main Process IPC Events ----
  window.petAPI.onSetCharacter((id) => { applyCharacter(id); });
  window.petAPI.onSetAnimMode(async (m) => {
    animMode = m === "classic" ? "classic" : "rig";
    await ensureCharacterAssets(character, animMode);
    invalidateHitCache();
    drawCurrentFrame();
    console.log("ANIM_MODE:" + animMode);
  });
  window.petAPI.onPrefsChanged((p) => {
    if (!p) return;
    prefs = Object.assign(prefs, p);
    if (!prefs.windowPerch && perchedWin) { clearPerch(); fallVy = 0; setLocomotion("fall"); }
    // v2.2.3: quiet mode no longer cuts a walk short; the current walk / sit finishes naturally.
    if (Boolean(prefs.quietMode) !== bc.quietMode) bc.setQuietMode(prefs.quietMode);
  });
  window.petAPI.onSetWindowPerch((v) => {
    prefs.windowPerch = Boolean(v);
    if (!prefs.windowPerch && perchedWin) { clearPerch(); fallVy = 0; setLocomotion("fall"); }
  });
  window.petAPI.onWindowsUpdate((list) => {
    desktopWindows = Array.isArray(list) ? list : [];
    if (perchedWinId) {
      const updated = desktopWindows.find((w) => w.id === perchedWinId);
      if (!updated || updated.y < 100 || updated.width < 180) {
        clearPerch();
        if (bc.locomotion !== "drag") { fallVy = 0; setLocomotion("fall"); }
      } else {
        perchedWin = updated;
        if (bc.locomotion !== "drag" && bc.locomotion !== "fall") {
          posY = windowLedgeY(updated);
          posX = Math.max(activeMinX(), Math.min(activeMaxX(), posX));
          sendMove(posX, posY, true);
        }
      }
    }
  });
  window.petAPI.onCursor((info) => {
    if (!info) return;
    cursorScreen = { x: info.x, y: info.y };
    if (bc.locomotion === "drag") { posX = info.winX; posY = info.winY; markBubbleDirty(); }
    lastCursorMoveTime = performance.now();
  });
  window.petAPI.onSetSleep((shouldSleep) => {
    if (shouldSleep) {
      setLocomotion("sleep");
    } else {
      const wasSleeping = bc.locomotion === "sleep";
      lastInteractionTime = performance.now();
      bc.noteUserInteraction(handleAutonomousAction);
      setLocomotion(perchedWin ? "sit" : "idle", 0, perchedWin ? "perch" : "none");
      if (wasSleeping) {
        handleInteractionFeedback("wake", { force: true });
      }
    }
  });
  window.petAPI.onRemind((info) => {
    if (!info) return;
    if (info.kind === "random") {
      if (bc.locomotion === "sleep" || bc.locomotion === "drag" || bc.locomotion === "fall") return;
      if (prefs.quietMode || !bc.allowsProactive("random_talk")) return; // quiet mode: no autonomous chatter
      say(pick(lines().idle));
      return;
    }
    wakeAndReact();
    say(info.text);
  });
  window.petAPI.onSayRandom(() => {
    const wasSleeping = bc.locomotion === "sleep";
    wakeAndReact();
    if (wasSleeping) say(pick(lines().wake));
    else if (Math.random() < 0.35) say(pick(lines()[periodOf(new Date().getHours())]));
    else say(pick(lines().click.concat(lines().idle)));
  });
  window.petAPI.onDropped((info) => {
    if (!info) return;
    posX = info.bounds.x; posY = info.bounds.y; workArea = info.workArea; floorY = info.floorY;
    lastSentX = Math.round(posX); lastSentY = Math.round(posY);
    const landed = findSurfaceUnder(posX, posY, 44);
    if (landed) {
      perchedWinId = landed.id; perchedWin = landed;
      posY = windowLedgeY(landed);
      posX = Math.max(activeMinX(), Math.min(activeMaxX(), posX));
      sendMove(posX, posY, true);
      rig.triggerLandSquish();
      setLocomotion("sit", 0, "perch");
      say(pick(lines().perch));
    } else if (posY < floorY - 4) {
      clearPerch(); fallVy = 0; setLocomotion("fall");
    } else {
      clearPerch(); posY = floorY;
      sendMove(posX, posY, true);
      rig.triggerLandSquish();
      setLocomotion("idle");
      window.petAPI.savePos(Math.round(posX), Math.round(posY));
    }
  });
  window.petAPI.onResetFloor(async () => {
    clearPerch();
    const info = await window.petAPI.getBoundsAndWorkArea();
    if (info) { posX = info.bounds.x; posY = info.floorY; workArea = info.workArea; floorY = info.floorY; prevPosX = posX; prevPosY = posY; }
    if (bc.locomotion === "fall" || bc.locomotion === "drag" || bc.locomotion === "sit") setLocomotion("idle");
    markBubbleDirty();
  });

  // ---- BehaviorController Action Callback ----
  function handleAutonomousAction(action, opts = {}) {
    const durationMs = opts.durationMs || 0;
    if (action === "double_blink") {
      rig.requestDoubleBlink();
    } else if (action === "sit_rest") {
      // Try hopping onto a window ledge occasionally if available, otherwise autonomous ground sit
      if (prefs.windowPerch && !prefs.quietMode && bc.allowsProactive("perch_climb") && desktopWindows.length > 0 && performance.now() >= nextPerchTryAt && !perchedWin) {
        const perchPref = bc.getPersonality(character).perchPreference || 1;
        nextPerchTryAt = performance.now() + (60000 + Math.random() * 50000) / Math.max(0.25, perchPref);
        const cands = desktopWindows.filter((w) => w.width >= 220 && w.y >= 150 && w.y < workArea.y + workArea.height - 90);
        if (cands.length > 0) {
          const w = cands[Math.floor(Math.random() * cands.length)];
          perchedWinId = w.id; perchedWin = w;
          posX = Math.max(activeMinX(), Math.min(activeMaxX(), w.x + w.width * (0.25 + Math.random() * 0.5) - WIN_W * 0.5));
          posY = windowLedgeY(w);
          sendMove(posX, posY, true);
          rig.triggerLandSquish();
          setLocomotion("sit", 0, "perch");
          say(pick(lines().perch));
          return;
        }
      }
      setLocomotion("sit", 0, "autonomous");
    } else if (action === "stand_up") {
      // Smooth stand-up: locomotion -> idle eases rig.sitLinear from 1 -> 0 while any overlay runs in parallel
      if (bc.locomotion === "sit" && !perchedWin) {
        setLocomotion("idle");
      }
    } else if (action === "walk") {
      if (isDragging || bc.locomotion === "drag" || bc.locomotion === "fall" || bc.locomotion === "sleep") return;
      const lo = activeMinX(), hi = activeMaxX();
      facing = posX <= lo + 24 ? 1 : (posX >= hi - 24 ? -1 : (Math.random() < 0.5 ? 1 : -1));
      setLocomotion("walk", durationMs || 3800);
    }
  }

  // ---- 3-Layer Decoupled Main Loop (A: Behavior Decision, B: Physics/Anim Update, C: Canvas Draw) ----
  let lastBehTime = 0;
  let lastRigTime = 0;
  let lastRenderTime = 0;
  let lastHudTime = 0;
  let statFrames = 0, statFps = 0, statMovePerSec = 0;
  let statBehMs = 0, statUpdMs = 0, statDrawMs = 0;
  let statWindowStart = performance.now();

  function tick(now) {
    const rawDt = RT.computeFrameDt(now, prevTick, 0.1);
    prevTick = now;

    if (loaded) {
      // Classic frame advance
      const stepMs = FRAME_MS[bc.locomotion] || 200;
      if (now - lastFrameTime >= stepMs) {
        frameIndex = (frameIndex + 1) % (FRAME_COUNTS[bc.locomotion] || 1);
        lastFrameTime = now;
      }

      // Locomotion movement (walk / fall / auto-sleep); drag strictly prevents autonomous walk from moving window
      if (bc.locomotion === "walk" && !isDragging) {
        posX += facing * WALK_SPEED * rawDt;
        const lo = activeMinX(), hi = activeMaxX();
        if (posX <= lo) { posX = lo; facing = 1; }
        else if (posX >= hi) { posX = hi; facing = -1; }
        posY = activeFloorY();
        sendMove(posX, posY, false);
        if (now >= walkEndTime) {
          sendMove(posX, posY, true);
          setLocomotion(perchedWin ? "sit" : "idle", 0, perchedWin ? "perch" : "none");
          if (!perchedWin) window.petAPI.savePos(Math.round(posX), Math.round(posY));
        }
      } else if (bc.locomotion === "idle" || bc.locomotion === "sit") {
        if (now - lastInteractionTime >= SLEEP_AFTER_MS) {
          setLocomotion("sleep");
        }
      } else if (bc.locomotion === "fall") {
        const oldY = posY;
        fallVy += GRAVITY * rawDt;
        posY += fallVy * rawDt;
        let hitWin = null;
        if (prefs.windowPerch && desktopWindows.length) {
          const cx = posX + WIN_W * 0.5;
          for (const w of desktopWindows) {
            if (w.width < 180 || w.y < 140) continue;
            if (cx >= w.x + 28 && cx <= w.x + w.width - 28) {
              const ly = windowLedgeY(w);
              if (oldY <= ly + 6 && posY >= ly) { hitWin = w; break; }
            }
          }
        }
        if (hitWin) {
          perchedWinId = hitWin.id; perchedWin = hitWin;
          posY = windowLedgeY(hitWin); fallVy = 0;
          sendMove(posX, posY, true);
          rig.triggerLandSquish();
          setLocomotion("sit", 0, "perch");
        } else if (posY >= floorY) {
          clearPerch(); posY = floorY; fallVy = 0;
          sendMove(posX, posY, true);
          rig.triggerLandSquish();
          setLocomotion("idle");
          window.petAPI.savePos(Math.round(posX), Math.round(posY));
        } else {
          sendMove(posX, posY, false);
        }
      }

      const talking = bubbleVisible && bubble.classList.contains("show");
      const deepSleep = bc.locomotion === "sleep" && rig.sleepLinear >= 1 && bc.overlay === "none";
      const isActive =
        bc.locomotion === "walk" || bc.locomotion === "drag" || bc.locomotion === "fall" ||
        bc.overlay !== "none" || talking || (now - lastCursorMoveTime < 1200) ||
        (rig.sitLinear > 0 && rig.sitLinear < 1) || (rig.sleepLinear > 0 && rig.sleepLinear < 1);
      const rates = RT.ratesForState({ deepSleep, isActive });

      // ---- Layer A: Behavior Decision ----
      // Deep sleep: 0 Hz (stopped); active/overlay: 60 Hz; calm idle/sit: 10 Hz
      behAccumDt += rawDt;
      if (!deepSleep) {
        const minBehMs = rates.behaviorMs;
        if (now - lastBehTime >= minBehMs) {
          lastBehTime = now;
          const dtBeh = behAccumDt;
          behAccumDt = 0;
          const tBeh0 = performance.now();
          const userActive = pointerDown || isDragging || (now - lastInteractionTime < 3000);
          bc.update(dtBeh, {
            charId: character,
            activityFreq: prefs.activityFreq,
            quietMode: prefs.quietMode,
            userActive,
            perched: Boolean(perchedWin),
            onAction: handleAutonomousAction,
          });
          statBehMs = statBehMs * 0.9 + (performance.now() - tBeh0) * 0.1;
        }
      } else {
        behAccumDt = 0;
        statBehMs *= 0.9;
      }

      // ---- Layer B: Animation / Physics Update ----
      // Deep sleep: 10 Hz lightweight sleep physics; calm idle/sit: 30 Hz; active: 60 Hz
      rigAccumDt += rawDt;
      const minRigMs = rates.rigMs;
      if (now - lastRigTime >= minRigMs) {
        lastRigTime = now;
        const dtRig = rigAccumDt;
        rigAccumDt = 0;

        // Smooth velocity estimate for spring physics (skipped in deep sleep)
        if (!deepSleep) {
          const rawVx = dtRig > 0.001 ? (posX - prevPosX) / dtRig : 0;
          const rawVy = dtRig > 0.001 ? (posY - prevPosY) / dtRig : 0;
          prevPosX = posX; prevPosY = posY;
          const kv = 1 - Math.exp(-14 * dtRig);
          smoothVx += (rawVx - smoothVx) * kv;
          smoothVy += (rawVy - smoothVy) * kv;
        }

        const tUpd0 = performance.now();
        if (animMode === "rig" && rig.isReady(character)) {
          if (deepSleep) {
            rig.updateSleep(dtRig, { particlesEnabled: prefs.particles });
          } else {
            const look = computeLook();
            const drowsy = (bc.locomotion === "idle" || bc.locomotion === "sit") && (now - lastInteractionTime > SLEEP_AFTER_MS - 10000);
            rig.update(dtRig, {
              locomotion: bc.locomotion,
              overlay: bc.overlay,
              overlayWeight: bc.overlayWeight,
              overlayWeights: bc.getOverlayWeights(),
              behavior: bc.behavior,
              behaviorMeta: bc.behaviorMeta,
              facing,
              vx: bc.locomotion === "walk" ? facing * WALK_SPEED : smoothVx,
              vy: smoothVy,
              talking,
              lookX: look.x,
              lookY: look.y,
              cursorFresh: look.fresh,
              personality: bc.getPersonality(character),
              gazeMode: prefs.gazeMode,
              particlesEnabled: prefs.particles,
              drowsy,
            });
          }
        }
        statUpdMs = statUpdMs * 0.9 + (performance.now() - tUpd0) * 0.1;
      }

      // ---- Layer C: Canvas Draw ----
      // Deep sleep: ~10 fps; calm idle/sit: ~24 fps; active: ~60 fps
      const minFrameMs = rates.frameMs;
      if (now - lastRenderTime >= minFrameMs) {
        lastRenderTime = now;
        const tDraw0 = performance.now();
        drawCurrentFrame();
        statDrawMs = statDrawMs * 0.9 + (performance.now() - tDraw0) * 0.1;
        statFrames++;
      }

      // Dirty-only bubble positioning
      if (bubbleDirty) positionBubble();

      // 1-second metrics window
      if (now - statWindowStart >= 1000) {
        const sec = (now - statWindowStart) / 1000;
        statFps = Math.round(statFrames / sec);
        statMovePerSec = Math.round(moveIpcCount / sec);
        statFrames = 0; moveIpcCount = 0; statWindowStart = now;
      }

      // Dev debug overlay (Stage 0)
      if (debugVisible && debugHud && now - lastHudTime >= 200) {
        lastHudTime = now;
        debugHud.textContent = [
          "loco: " + bc.locomotion + (bc.locomotion === "sit" ? "(" + bc.sitSource + ")" : "") + " | ov: " + bc.overlayState.current.name + "(" + bc.overlayState.current.weight.toFixed(2) + ")" + (bc.overlayState.pending ? " -> " + bc.overlayState.pending.name + "(" + bc.overlayState.pending.weight.toFixed(2) + ")" : ""),
          "beh: " + bc.behavior + " (" + bc.behaviorRemaining.toFixed(1) + "s)",
          "fps: " + statFps + " | beh: " + statBehMs.toFixed(3) + "ms | upd: " + statUpdMs.toFixed(3) + "ms | draw: " + statDrawMs.toFixed(2) + "ms",
          "move/s: " + statMovePerSec + " | hitReads: " + hitTestReads + " | " + character + "/" + animMode,
          "rig:" + rig.loadStates.ziye[0] + "/" + rig.loadStates.baijing[0] + " cls:" + classicState.ziye[0] + "/" + classicState.baijing[0],
          "seed: " + (debugSeedInfo.seeded ? debugSeedInfo.seed : "random") + " | quiet: " + bc.getQuietState().phase + " (ramp " + bc.getQuietState().ramp + ")",
          "decide: " + formatLastDecision(),
        ].join("\n");
      }
    }

    scheduleNextTick(bc.locomotion === "sleep" && rig.sleepLinear >= 1 && bc.overlay === "none");
  }

  let sleepTickTimer = null;
  let rafScheduled = false;
  function scheduleNextTick(isDeepSleep) {
    if (isDeepSleep) {
      if (sleepTickTimer !== null) return;
      sleepTickTimer = setTimeout(() => {
        sleepTickTimer = null;
        if (!rafScheduled) {
          rafScheduled = true;
          requestAnimationFrame((t) => { rafScheduled = false; tick(t); });
        }
      }, 92);
    } else {
      if (sleepTickTimer !== null) { clearTimeout(sleepTickTimer); sleepTickTimer = null; }
      if (!rafScheduled) {
        rafScheduled = true;
        requestAnimationFrame((t) => { rafScheduled = false; tick(t); });
      }
    }
  }
  function wakeLoop() {
    if (sleepTickTimer !== null) {
      clearTimeout(sleepTickTimer);
      sleepTickTimer = null;
      resetFrameClock();
      scheduleNextTick(false);
    }
  }

  async function init() {
    const [savedChar, savedMode, savedPrefs, isDbg] = await Promise.all([
      window.petAPI.getCharacter(),
      window.petAPI.getAnimMode(),
      window.petAPI.getPrefs(),
      window.petAPI.getDebugInfo ? window.petAPI.getDebugInfo() : window.petAPI.isDebug(),
    ]);
    const dbgInfo = (isDbg && typeof isDbg === "object") ? isDbg : { debug: Boolean(isDbg), seed: null };
    const isDebugMode = Boolean(dbgInfo.debug);
    // v2.2.3: seeded RNG only in debug mode with PET_SEED; otherwise Math.random
    if (isDebugMode) {
      bc.setDebug(true);
      if (dbgInfo.seed !== null && dbgInfo.seed !== undefined && dbgInfo.seed !== "") {
        bc.setRng(window.BehaviorController.createRandom(dbgInfo.seed), dbgInfo.seed);
        debugSeedInfo = { debug: true, seed: String(dbgInfo.seed), seeded: true };
      } else {
        debugSeedInfo = { debug: true, seed: null, seeded: false };
      }
    }
    animMode = savedMode === "classic" ? "classic" : "rig";
    if (savedPrefs) prefs = Object.assign(prefs, savedPrefs);
    if (prefs.quietMode) bc.setQuietMode(true);
    if (isDebugMode && debugHud) { debugVisible = true; debugHud.style.display = "block"; }

    // Lazy load ONLY current character + current mode!
    await applyCharacter(savedChar);

    const info = await window.petAPI.getBoundsAndWorkArea();
    if (info) {
      posX = info.bounds.x; posY = info.bounds.y; workArea = info.workArea; floorY = info.floorY;
      prevPosX = posX; prevPosY = posY;
      lastSentX = Math.round(posX); lastSentY = Math.round(posY);
    }

    drawCurrentFrame();
    resetFrameClock();
    scheduleNextTick(false);

    setTimeout(() => {
      if (bc.locomotion === "idle" && !prefs.quietMode && bc.allowsProactive("startup_greeting")) say(pick(lines()[periodOf(new Date().getHours())]));
    }, 1500);
  }

  function formatLastDecision() {
    const d = bc.lastDecision;
    if (!d) return "-";
    if (!d.picked) return "none (" + d.reason + ")";
    const others = (d.candidates || []).filter((c) => c.name !== d.picked).map((c) => c.name + ":" + c.reason + (c.cooldownLeft > 0 ? "(" + c.cooldownLeft + "s)" : "") + " w" + c.weight);
    return d.picked + " | " + others.join(", ");
  }

  // Test/verification hooks (used by xvfb acceptance suite & manual testing)
  window.__petDebug = {
    bc,
    rig,
    getDebugSeedInfo: () => Object.assign({}, debugSeedInfo),
    getDecisionLog: () => bc.decisionLog.slice(),
    setQuietMode: (on) => { prefs.quietMode = Boolean(on); return bc.setQuietMode(on); },
    setLocomotion,
    switchCharacter: (id) => applyCharacter(id),
    clearPerch: () => { clearPerch(); },
    triggerAutonomousSit: () => {
      clearPerch();
      bc.behavior = "sit_rest";
      bc.behaviorRemaining = 9.0;
      setLocomotion("sit", 0, "autonomous");
    },
    simulatePerchSit: () => {
      perchedWinId = "mock-win-1";
      perchedWin = { id: "mock-win-1", x: posX - 60, y: posY + WIN_H - FOOT_PAD, width: 420, height: 300 };
      setLocomotion("sit", 0, "perch");
    },
    handleInteractionFeedback,
    feedbackStats,
    simulateUserPet: () => {
      lastInteractionTime = performance.now();
      bc.noteUserInteraction(handleAutonomousAction);
      return handleInteractionFeedback("petting", { dir: 1, loopSec: 1.5, exitSec: 0.4 });
    },
    resetHitTestCount: () => { hitTestReads = 0; invalidateHitCache(); },
    setState: (s, ms) => {
      if (["idle", "walk", "sit", "fall", "sleep", "drag"].includes(s)) setLocomotion(s, ms || 3000);
      else bc.triggerOverlay(s, 0.2, (ms || 1800) / 1000, 0.35);
    },
    triggerOverlay: (name, loopSec) => bc.triggerOverlay(name, 0.18, loopSec || 1.6, 0.38),
    triggerPet: () => { bc.noteUserInteraction(handleAutonomousAction); return handleInteractionFeedback("petting", { dir: 1, loopSec: 1.5, exitSec: 0.4 }); },
    triggerCheekPoke: (s) => { bc.noteUserInteraction(handleAutonomousAction); return handleInteractionFeedback("pout", { side: s, loopSec: 1.8, exitSec: 0.4 }); },
    triggerDance: () => { bc.noteUserInteraction(handleAutonomousAction); return handleInteractionFeedback("dance", { loopSec: 3.2, exitSec: 0.45 }); },
    triggerWake: () => { setLocomotion(perchedWin ? "sit" : "idle", 0, perchedWin ? "perch" : "none"); return handleInteractionFeedback("wake", { force: true }); },
    getMetrics: () => ({
      fps: statFps, behMs: +statBehMs.toFixed(4), updMs: +statUpdMs.toFixed(4), drawMs: +statDrawMs.toFixed(3),
      movePerSec: statMovePerSec, hitTestReads,
      locomotion: bc.locomotion, sitSource: bc.sitSource, overlay: bc.overlay,
      overlayPhase: bc.overlayPhase, behavior: bc.behavior,
      rigLoad: Object.assign({}, rig.loadStates), classicLoad: Object.assign({}, classicState),
      log: bc.log.slice(), perchedWinId, posX, posY, character, animMode, prefs: Object.assign({}, prefs),
    }),
    simulateIdleMinutes: (mins, charId) => {
      const sim = new window.BehaviorController(debugSeedInfo.seeded ? { seed: debugSeedInfo.seed } : {});
      const dt = 0.25;
      const steps = Math.round((mins * 60) / dt);
      for (let i = 0; i < steps; i++) {
        sim.update(dt, { charId: charId || character, activityFreq: prefs.activityFreq, quietMode: prefs.quietMode, userActive: false, perched: false });
      }
      return sim.log;
    },
  };

  init().catch((err) => console.error("Pet init failed:", err));
})();