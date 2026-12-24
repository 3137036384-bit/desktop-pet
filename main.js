const { app, BrowserWindow, Menu, Tray, ipcMain, screen, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

// Ensure single instance
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const WIN_W = 216;
const WIN_H = 216;
const FOOT_PAD = 8; // Small transparent margin below shoes so feet sit cleanly on taskbar

let win = null;
let tray = null;
let isAlwaysOnTop = true;
let isSleeping = false;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let dragPollTimer = null;

// ---- character selection (紫夜 = first, 白鲸 = second) ----
const CHARACTERS = [
  { id: "ziye", label: "紫夜" },
  { id: "baijing", label: "白鲸" },
];
let currentCharacter = "ziye";

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function loadSettings() {
  try {
    const data = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    if (data && CHARACTERS.some((c) => c.id === data.character)) {
      currentCharacter = data.character;
    }
  } catch (_) {
    currentCharacter = "ziye";
  }
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify({ character: currentCharacter }), "utf8");
  } catch (err) {
    console.warn("保存设置失败:", err.message);
  }
}

function setCharacter(id) {
  if (!CHARACTERS.some((c) => c.id === id)) return;
  currentCharacter = id;
  saveSettings();
  if (win && !win.isDestroyed()) {
    win.webContents.send("pet:set-character", currentCharacter);
  }
  refreshTrayMenu();
}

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

function buildContextMenu() {
  return Menu.buildFromTemplate([
    {
      label: isSleeping ? "唤醒她" : "让她睡觉",
      click: () => {
        isSleeping = !isSleeping;
        if (win && !win.isDestroyed()) {
          win.webContents.send("pet:set-sleep", isSleeping);
        }
        refreshTrayMenu();
      },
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
      label: "切换角色",
      submenu: CHARACTERS.map((c) => ({
        label: c.label,
        type: "radio",
        checked: currentCharacter === c.id,
        click: () => setCharacter(c.id),
      })),
    },
    {
      label: "回到屏幕底部",
      click: () => {
        if (win && !win.isDestroyed()) {
          const wa = getWorkAreaForWindow();
          const b = win.getBounds();
          const nx = Math.max(wa.x, Math.min(b.x, wa.x + wa.width - WIN_W));
          const ny = getFloorY(wa);
          win.setBounds({ x: Math.round(nx), y: Math.round(ny), width: WIN_W, height: WIN_H });
          win.webContents.send("pet:reset-floor");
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
  const startX = Math.round(wa.x + wa.width - WIN_W - 80);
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
ipcMain.handle("pet:get-character", () => currentCharacter);

ipcMain.handle("pet:get-bounds-and-workarea", () => {
  if (!win || win.isDestroyed()) return null;
  const bounds = win.getBounds();
  const wa = getWorkAreaForWindow();
  return { bounds, workArea: wa, floorY: getFloorY(wa) };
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
    win.webContents.send("pet:dropped", { bounds, workArea: wa, floorY: getFloorY(wa) });
  }
});

app.whenReady().then(() => {
  loadSettings();
  createWindow();
  // Smoke-test exit hook when PET_SMOKE_TEST=1
  if (process.env.PET_SMOKE_TEST === "1") {
    setTimeout(() => {
      console.log("PET_SMOKE_TEST_OK");
      app.quit();
    }, 2500);
  }
});

app.on("window-all-closed", () => {
  app.quit();
});
