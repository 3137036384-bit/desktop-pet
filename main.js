const { app, BrowserWindow, Menu, Tray, ipcMain, screen, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");
const { WindowTracker } = require("./win-windows");

// Ensure single instance
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

// Window layout (v1.2): the window is taller and wider than the pet so a speech
// bubble can be drawn above her head. The pet itself stays 216x216 at the bottom centre.
const PET = 216;
const WIN_W = 340;
const WIN_H = 376;
const SIDE = (WIN_W - PET) / 2; // 62
const FOOT_PAD = 8; // Small transparent margin below shoes so feet sit cleanly on taskbar

// Test mode: PET_TEST_FAST=1 makes one "minute" last one second.
const FAST = process.env.PET_TEST_FAST === "1";
const MINUTE_MS = FAST ? 1000 : 60 * 1000;

let win = null;
let tray = null;
let settingsWin = null;
let isAlwaysOnTop = true;
let isSleeping = false;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let dragPollTimer = null;

// ---- characters (紫夜 = first, 白鲸 = second) ----
const CHARACTERS = [
  { id: "ziye", label: "紫夜" },
  { id: "baijing", label: "白鲸" },
];

// ---- settings (persisted in userData/settings.json) ----
const WATER_CHOICES = [30, 45, 60, 90, 120];
const DEFAULTS = {
  character: "ziye",
  animMode: "rig", // "rig" (高级分层动画) | "classic" (经典帧动画)
  windowPerch: true, // 爬窗口
  activityFreq: "medium", // low | medium | high
  gazeMode: "mouse", // mouse | wander | rest
  quietMode: false, // 安静模式：不自主散步/坐下/说话/随机气泡，保留眨眼、视线、互动与用户设置的提醒
  particles: true, // 粒子效果开关
  lastPos: null, // { x, y } 记住上次窗口位置
  hourlyChime: true,
  waterReminder: true,
  waterIntervalMin: 60,
  studyReminder: true,
  randomTalk: true,
  quietHours: true, // 免打扰 0:00–7:00
  studyTimes: ["20:00"],
};
let settings = JSON.parse(JSON.stringify(DEFAULTS));

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function isValidTime(t) {
  return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

function normalizeStudyTimes(list) {
  if (!Array.isArray(list)) return DEFAULTS.studyTimes.slice();
  const out = [];
  for (const t of list) {
    if (isValidTime(t) && !out.includes(t)) out.push(t);
  }
  out.sort();
  return out.slice(0, 12);
}

function loadSettings() {
  settings = JSON.parse(JSON.stringify(DEFAULTS));
  try {
    const data = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    if (data && typeof data === "object") {
      if (CHARACTERS.some((c) => c.id === data.character)) settings.character = data.character;
      if (data.animMode === "rig" || data.animMode === "classic") settings.animMode = data.animMode;
      if (["low", "medium", "high"].includes(data.activityFreq)) settings.activityFreq = data.activityFreq;
      if (["mouse", "wander", "rest"].includes(data.gazeMode)) settings.gazeMode = data.gazeMode;
      if (data.lastPos && typeof data.lastPos.x === "number" && typeof data.lastPos.y === "number") settings.lastPos = { x: Math.round(data.lastPos.x), y: Math.round(data.lastPos.y) };
      for (const k of ["hourlyChime", "waterReminder", "studyReminder", "randomTalk", "quietHours", "windowPerch", "quietMode", "particles"]) {
        if (typeof data[k] === "boolean") settings[k] = data[k];
      }
      if (WATER_CHOICES.includes(Number(data.waterIntervalMin))) settings.waterIntervalMin = Number(data.waterIntervalMin);
      if (data.studyTimes !== undefined) settings.studyTimes = normalizeStudyTimes(data.studyTimes);
    }
  } catch (_) {
    // missing or broken file -> defaults
  }
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), "utf8");
  } catch (err) {
    console.warn("保存设置失败:", err.message);
  }
}

function sendToPet(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function setAnimMode(mode) {
  if (mode !== "rig" && mode !== "classic") return;
  settings.animMode = mode;
  saveSettings();
  sendToPet("pet:set-anim-mode", settings.animMode);
  refreshTrayMenu();
  console.log("SETTING:animMode=" + mode);
}

function setCharacter(id) {
  if (!CHARACTERS.some((c) => c.id === id)) return;
  settings.character = id;
  saveSettings();
  sendToPet("pet:set-character", settings.character);
  refreshTrayMenu();
}

function updateSetting(key, value) {
  settings[key] = value;
  saveSettings();
  if (key === "waterReminder" || key === "waterIntervalMin") scheduleWater();
  if (key === "windowPerch") { sendToPet("pet:set-window-perch", settings.windowPerch); if (windowTracker) { if (settings.windowPerch) windowTracker.start(); else windowTracker.stop(); } }
  if (["activityFreq", "gazeMode", "quietMode", "particles", "windowPerch"].includes(key)) {
    sendToPet("pet:prefs-changed", { activityFreq: settings.activityFreq, gazeMode: settings.gazeMode, quietMode: settings.quietMode, particles: settings.particles, windowPerch: settings.windowPerch });
  }
  refreshTrayMenu();
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send("settings:changed", settings);
  console.log("SETTING:" + key + "=" + JSON.stringify(value));
}

// ---- geometry ----
function getWorkAreaForWindow() {
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    const disp = screen.getDisplayNearestPoint({
      x: Math.round(b.x + b.width / 2),
      y: Math.round(b.y + b.height / 2),
    });
    return disp.workArea;
  }
  return screen.getPrimaryDisplay().workArea;
}

function getFloorY(workArea) {
  return workArea.y + workArea.height - WIN_H + FOOT_PAD;
}

// Horizontal limits for the window so the pet (centred) can reach both screen edges.
function xLimits(wa) {
  return { minX: wa.x - SIDE, maxX: wa.x + wa.width - WIN_W + SIDE };
}

// ---- lines ----
function pad2(n) {
  return String(n).padStart(2, "0");
}
function hhmm(d) {
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function hourlyLines(character, d) {
  const h = d.getHours();
  const t = pad2(h) + ":00";
  const ziye = character !== "baijing";
  if (h >= 5 && h < 9) {
    return ziye
      ? ["现在是 " + t + "。早上好，新的一天开始了。", t + " 了，吃过早饭再出门吧。"]
      : ["早上好呀～现在是 " + t + " 啦。", "现在是 " + t + "，新的一天也要元气满满哦～"];
  }
  if (h >= 9 && h < 12) {
    return ziye
      ? ["现在是 " + t + "。上午时间宝贵，专心做事吧。", t + " 了，手头的事一件件来。"]
      : ["现在是 " + t + " 啦～上午也要加油哦。", t + " 了呢，记得坐直、放松一下肩膀～"];
  }
  if (h === 12) {
    return ziye
      ? ["现在是 " + t + "，该吃午饭了。", t + "。午休一会儿，下午才有精神。"]
      : ["现在是 " + t + " 啦～记得好好吃午饭哦。", t + " 了，吃完饭眯一会儿吧～"];
  }
  if (h >= 13 && h < 18) {
    return ziye
      ? ["现在是 " + t + "。下午了，保持节奏。", t + " 了，累了就站起来活动一下。"]
      : ["现在是 " + t + " 啦～下午也慢慢来，不着急。", t + " 了呢，喝口水休息一下吧～"];
  }
  if (h >= 18 && h < 20) {
    return ziye
      ? ["现在是 " + t + "。傍晚了，今天辛苦了。", t + " 了，吃晚饭了吗？"]
      : ["现在是 " + t + " 啦～傍晚好，今天也辛苦啦。", t + " 了，记得吃晚饭哦～"];
  }
  if (h >= 20 && h < 23) {
    return ziye
      ? ["现在是 " + t + "。晚上适合安静地学习。", t + " 了，复习一会儿再休息吧。"]
      : ["现在是 " + t + " 啦～晚上的时间可以留给自己哦。", t + " 了呢，看会儿书吧～"];
  }
  return ziye
    ? ["现在是 " + t + "。夜深了，早点休息。", t + " 了，别熬太晚。"]
    : ["现在是 " + t + " 啦～夜深了，早点睡哦。", t + " 了，明天还要加油呢～"];
}

function waterLines(character) {
  return character === "baijing"
    ? ["喝口水吧～身体会感谢你的。", "该喝水啦～小口小口慢慢喝哦。", "水杯里还有水吗？喝一点吧～", "休息一下，喝口水再继续～"]
    : ["该喝水了。", "喝口水，休息一下眼睛。", "别等渴了才喝水。", "起来倒杯水吧，顺便活动一下。"];
}

function studyLines(character, t) {
  return character === "baijing"
    ? [t + " 啦～该学习啦，我们一起加油吧。", "到学习时间啦～先从一小会儿开始就好。", "该学习咯～今天也进步一点点。", "学习时间到～翻开书，慢慢来就好呀。"]
    : [t + "，该学习了。", "学习时间到。先定个小目标，开始吧。", "该复习了，专升本加油。", "坐下来学习吧，坚持就是进步。"];
}

// ---- reminder scheduler ----
let waterTimer = null;
let nextRandomTalkAt = 0;
let lastHourKey = "";
let lastStudyKey = "";

function inQuietHours(d) {
  return settings.quietHours && d.getHours() < 7;
}

function scheduleRandomTalk() {
  const mins = 10 + Math.random() * 10; // 10–20 minutes
  nextRandomTalkAt = Date.now() + mins * MINUTE_MS;
}

function scheduleWater() {
  if (waterTimer) clearInterval(waterTimer);
  waterTimer = null;
  if (!settings.waterReminder) return;
  waterTimer = setInterval(() => {
    const now = new Date();
    if (inQuietHours(now)) return;
    sendToPet("pet:remind", { kind: "water", text: pick(waterLines(settings.character)) });
    console.log("REMINDER:water " + hhmm(now));
  }, settings.waterIntervalMin * MINUTE_MS);
}

function schedulerTick() {
  const now = new Date();
  const quiet = inQuietHours(now);

  // hourly chime at each full hour (test mode: every 10 seconds instead)
  const hourDue = FAST ? now.getSeconds() % 10 === 0 : now.getMinutes() === 0;
  if (hourDue) {
    const key = FAST ? "fast-" + Math.floor(now.getTime() / 10000) : now.toDateString() + "-" + now.getHours();
    if (key !== lastHourKey) {
      lastHourKey = key;
      if (settings.hourlyChime && !quiet) {
        sendToPet("pet:remind", { kind: "hourly", text: pick(hourlyLines(settings.character, now)) });
        console.log("REMINDER:hourly " + hhmm(now));
      }
    }
  }

  // study reminders
  const t = hhmm(now);
  // test mode: pretend a study time arrives every 15 seconds
  const studyDue = FAST ? now.getSeconds() % 15 === 0 : settings.studyTimes.includes(t);
  if (settings.studyReminder && studyDue) {
    const key = FAST ? "fast-" + Math.floor(now.getTime() / 15000) : now.toDateString() + " " + t;
    if (key !== lastStudyKey) {
      lastStudyKey = key;
      if (!quiet) {
        sendToPet("pet:remind", { kind: "study", text: pick(studyLines(settings.character, FAST ? (settings.studyTimes[0] || t) : t)) });
        console.log("REMINDER:study " + t);
      }
    }
  }

  // random chatter
  if (Date.now() >= nextRandomTalkAt) {
    scheduleRandomTalk();
    if (settings.randomTalk && !quiet) {
      sendToPet("pet:remind", { kind: "random" });
      console.log("REMINDER:random " + hhmm(now));
    }
  }
}

function startScheduler() {
  const now = new Date();
  // Don't chime for the current hour right at startup.
  lastHourKey = now.toDateString() + "-" + now.getHours();
  lastStudyKey = now.toDateString() + " " + hhmm(now);
  scheduleRandomTalk();
  scheduleWater();
  setInterval(schedulerTick, FAST ? 200 : 5000);
}

// ---- settings window (学习时间) ----
function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 380,
    height: 500,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "提醒设置 - 学习时间",
    alwaysOnTop: true,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "assets", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "settings-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, "settings.html"));
  settingsWin.on("closed", () => {
    settingsWin = null;
  });
}

// ---- menus ----
function buildContextMenu() {
  return Menu.buildFromTemplate([
    {
      label: isSleeping ? "唤醒她" : "让她睡觉",
      click: () => {
        isSleeping = !isSleeping;
        sendToPet("pet:set-sleep", isSleeping);
        refreshTrayMenu();
      },
    },
    {
      label: "让她说句话",
      click: () => sendToPet("pet:say-random", {}),
    },
    {
      label: "窗口置顶",
      type: "checkbox",
      checked: isAlwaysOnTop,
      click: (item) => {
        isAlwaysOnTop = item.checked;
        if (win && !win.isDestroyed()) {
          win.setAlwaysOnTop(isAlwaysOnTop, "screen-saver");
        }
        refreshTrayMenu();
      },
    },
    {
      label: "爬窗口",
      type: "checkbox",
      checked: settings.windowPerch,
      click: (menuItem) => updateSetting("windowPerch", menuItem.checked),
    },
    {
      label: "切换角色",
      submenu: CHARACTERS.map((c) => ({
        label: c.label,
        type: "radio",
        checked: settings.character === c.id,
        click: () => setCharacter(c.id),
      })),
    },
    {
      label: "动画模式",
      submenu: [
        {
          label: "高级动画（分层）",
          type: "radio",
          checked: settings.animMode === "rig",
          click: () => setAnimMode("rig"),
        },
        {
          label: "经典帧动画",
          type: "radio",
          checked: settings.animMode === "classic",
          click: () => setAnimMode("classic"),
        },
      ],
    },
    {
      label: "行为与外观",
      submenu: [
        {
          label: "自主活动频率",
          submenu: [
            { label: "低（更安静）", type: "radio", checked: settings.activityFreq === "low", click: () => updateSetting("activityFreq", "low") },
            { label: "中（默认）", type: "radio", checked: settings.activityFreq === "medium", click: () => updateSetting("activityFreq", "medium") },
            { label: "高（稍活泼）", type: "radio", checked: settings.activityFreq === "high", click: () => updateSetting("activityFreq", "high") },
          ],
        },
        {
          label: "眼神追踪模式",
          submenu: [
            { label: "跟随鼠标（默认）", type: "radio", checked: settings.gazeMode === "mouse", click: () => updateSetting("gazeMode", "mouse") },
            { label: "自主游移", type: "radio", checked: settings.gazeMode === "wander", click: () => updateSetting("gazeMode", "wander") },
            { label: "休息（不追踪）", type: "radio", checked: settings.gazeMode === "rest", click: () => updateSetting("gazeMode", "rest") },
          ],
        },
        { type: "separator" },
        {
          label: "安静模式（不主动散步、坐下或说话）",
          type: "checkbox",
          checked: settings.quietMode,
          click: (item) => updateSetting("quietMode", item.checked),
        },
        {
          label: "粒子效果（爱心 / 音符 / Zzz）",
          type: "checkbox",
          checked: settings.particles,
          click: (item) => updateSetting("particles", item.checked),
        },
      ],
    },
    {
      label: "提醒设置",
      submenu: [
        {
          label: "整点报时",
          type: "checkbox",
          checked: settings.hourlyChime,
          click: (item) => updateSetting("hourlyChime", item.checked),
        },
        {
          label: "喝水提醒",
          type: "checkbox",
          checked: settings.waterReminder,
          click: (item) => updateSetting("waterReminder", item.checked),
        },
        {
          label: "喝水间隔",
          submenu: WATER_CHOICES.map((m) => ({
            label: "每 " + m + " 分钟",
            type: "radio",
            checked: settings.waterIntervalMin === m,
            click: () => updateSetting("waterIntervalMin", m),
          })),
        },
        {
          label: "学习提醒",
          type: "checkbox",
          checked: settings.studyReminder,
          click: (item) => updateSetting("studyReminder", item.checked),
        },
        {
          label: "随机说话",
          type: "checkbox",
          checked: settings.randomTalk,
          click: (item) => updateSetting("randomTalk", item.checked),
        },
        {
          label: "免打扰时段（0:00–7:00 不提醒）",
          type: "checkbox",
          checked: settings.quietHours,
          click: (item) => updateSetting("quietHours", item.checked),
        },
        { type: "separator" },
        {
          label: "设置学习时间…",
          click: () => openSettingsWindow(),
        },
      ],
    },
    {
      label: "回到屏幕底部",
      click: () => {
        if (win && !win.isDestroyed()) {
          const wa = getWorkAreaForWindow();
          const b = win.getBounds();
          const lim = xLimits(wa);
          const nx = Math.max(lim.minX, Math.min(b.x, lim.maxX));
          const ny = getFloorY(wa);
          win.setBounds({ x: Math.round(nx), y: Math.round(ny), width: WIN_W, height: WIN_H });
          sendToPet("pet:reset-floor");
        }
      },
    },
    { type: "separator" },
    {
      label: "退出桌面宠物",
      click: () => {
        app.quit();
      },
    },
  ]);
}

function refreshTrayMenu() {
  if (tray && !tray.isDestroyed()) {
    tray.setContextMenu(buildContextMenu());
  }
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const startX = Math.round(wa.x + wa.width - PET - 80 - SIDE);
  const startY = Math.round(getFloorY(wa));

  const iconPath = path.join(__dirname, "assets", "icon.png");

  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: startX,
    y: startY,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    alwaysOnTop: isAlwaysOnTop,
    skipTaskbar: true,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // Kept false because an always-on-top desktop pet is normally unfocused; Chromium backgroundThrottling
      // would stall visible idle/walk animations. CPU is actively reduced by our 3-layer sleep/idle scheduler.
      backgroundThrottling: false,
    },
  });

  if (isAlwaysOnTop) {
    win.setAlwaysOnTop(true, "screen-saver");
  }

  win.loadFile(path.join(__dirname, "index.html"));

  // Tray icon so user can always control or quit the pet
  try {
    const trayImg = nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 });
    tray = new Tray(trayImg);
    tray.setToolTip("桌面宠物");
    tray.setContextMenu(buildContextMenu());
    tray.on("click", () => {
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
      }
    });
  } catch (err) {
    // Tray may not be available in headless Linux test environments
    console.warn("Tray init skipped:", err.message);
  }
}

// IPC handlers
ipcMain.handle("pet:get-character", () => settings.character);
ipcMain.handle("pet:get-anim-mode", () => settings.animMode);
ipcMain.handle("pet:get-window-perch", () => settings.windowPerch);
ipcMain.handle("pet:get-prefs", () => ({
  activityFreq: settings.activityFreq,
  gazeMode: settings.gazeMode,
  quietMode: settings.quietMode,
  particles: settings.particles,
  windowPerch: settings.windowPerch,
}));
ipcMain.handle("pet:is-debug", () => process.env.PET_DEBUG === "1");
// v2.2.3: debug-only seed for reproducible autonomous behavior (PET_DEBUG=1 + PET_SEED=<seed>)
ipcMain.handle("pet:debug-info", () => {
  const debug = process.env.PET_DEBUG === "1";
  const seed = debug && process.env.PET_SEED !== undefined && process.env.PET_SEED !== "" ? String(process.env.PET_SEED) : null;
  return { debug, seed };
});
ipcMain.handle("pet:get-app-metrics", () => app.getAppMetrics());
ipcMain.on("pet:save-pos", (_e, pos) => {
  if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
    settings.lastPos = { x: Math.round(pos.x), y: Math.round(pos.y) };
    saveSettings();
  }
});

let windowTracker = null;
function startWindowTracker() {
  windowTracker = new WindowTracker(
    (list) => sendToPet("pet:windows", list),
    (rect) => {
      try { return screen.screenToDipRect(win || null, rect); } catch (_) { return rect; }
    }
  );
  if (settings.windowPerch) windowTracker.start();
}

let lastCursorX = -99999;
let lastCursorY = -99999;
let cursorTimer = null;
function startCursorTracker() {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || isSleeping || (settings.gazeMode !== "mouse" && !isDragging)) return;
    const c = screen.getCursorScreenPoint();
    if (c.x === lastCursorX && c.y === lastCursorY) return;
    lastCursorX = c.x;
    lastCursorY = c.y;
    const b = win.getBounds();
    sendToPet("pet:cursor", { x: c.x, y: c.y, winX: b.x, winY: b.y });
  }, 40);
}

ipcMain.handle("pet:get-bounds-and-workarea", () => {
  if (!win || win.isDestroyed()) return null;
  const bounds = win.getBounds();
  const wa = getWorkAreaForWindow();
  return { bounds, workArea: wa, floorY: getFloorY(wa), side: SIDE, pet: PET };
});

ipcMain.on("pet:move", (_event, x, y) => {
  if (!win || win.isDestroyed() || isDragging) return;
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIN_W, height: WIN_H });
});

ipcMain.on("pet:sleep-state-changed", (_event, sleeping) => {
  isSleeping = Boolean(sleeping);
  refreshTrayMenu();
});

ipcMain.on("pet:show-menu", () => {
  if (!win || win.isDestroyed()) return;
  buildContextMenu().popup({ window: win });
});

ipcMain.on("pet:set-ignore-mouse", (_event, ignore) => {
  if (!win || win.isDestroyed() || isDragging) return;
  win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on("pet:drag-start", () => {
  if (!win || win.isDestroyed()) return;
  isDragging = true;
  win.setIgnoreMouseEvents(false);
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  dragOffset = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };

  if (dragPollTimer) clearInterval(dragPollTimer);
  dragPollTimer = setInterval(() => {
    if (!isDragging || !win || win.isDestroyed()) return;
    const c = screen.getCursorScreenPoint();
    win.setBounds({
      x: Math.round(c.x - dragOffset.x),
      y: Math.round(c.y - dragOffset.y),
      width: WIN_W,
      height: WIN_H,
    });
  }, 16);
});

ipcMain.on("pet:drag-end", () => {
  isDragging = false;
  if (dragPollTimer) {
    clearInterval(dragPollTimer);
    dragPollTimer = null;
  }
  if (win && !win.isDestroyed()) {
    const bounds = win.getBounds();
    const wa = getWorkAreaForWindow();
    sendToPet("pet:dropped", { bounds, workArea: wa, floorY: getFloorY(wa) });
  }
});

// settings window IPC
ipcMain.handle("settings:get", () => settings);
ipcMain.on("settings:save-study-times", (_e, list) => {
  settings.studyTimes = normalizeStudyTimes(list);
  saveSettings();
  console.log("SETTING:studyTimes=" + JSON.stringify(settings.studyTimes));
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send("settings:changed", settings);
});
ipcMain.on("settings:set-flag", (_e, key, value) => {
  if (["hourlyChime", "waterReminder", "studyReminder", "randomTalk", "quietHours"].includes(key)) {
    updateSetting(key, Boolean(value));
  }
});
ipcMain.on("settings:close", () => {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
});

app.whenReady().then(() => {
  loadSettings();
  createWindow();
  startScheduler();
  startCursorTracker();
  startWindowTracker();
  // Smoke-test exit hook when PET_SMOKE_TEST=1
  if (process.env.PET_SMOKE_TEST === "1") {
    setTimeout(() => {
      console.log("PET_SMOKE_TEST_OK");
      app.quit();
    }, 2500);
  }
});

app.on("before-quit", () => { if (windowTracker) windowTracker.stop(); });

app.on("window-all-closed", () => {
  app.quit();
});
