const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("petAPI", {
  getCharacter: () => ipcRenderer.invoke("pet:get-character"),
  getAnimMode: () => ipcRenderer.invoke("pet:get-anim-mode"),
  onSetAnimMode: (cb) => ipcRenderer.on("pet:set-anim-mode", (_e, m) => cb(m)),
  onCursor: (cb) => ipcRenderer.on("pet:cursor", (_e, info) => cb(info)),
  getWindowPerch: () => ipcRenderer.invoke("pet:get-window-perch"),
  onSetWindowPerch: (cb) => ipcRenderer.on("pet:set-window-perch", (_e, v) => cb(v)),
  onWindowsUpdate: (cb) => ipcRenderer.on("pet:windows", (_e, list) => cb(list)),
  onSetCharacter: (cb) => ipcRenderer.on("pet:set-character", (_e, id) => cb(id)),
  getBoundsAndWorkArea: () => ipcRenderer.invoke("pet:get-bounds-and-workarea"),
  move: (x, y) => ipcRenderer.send("pet:move", x, y),
  setIgnoreMouse: (ignore) => ipcRenderer.send("pet:set-ignore-mouse", ignore),
  dragStart: () => ipcRenderer.send("pet:drag-start"),
  dragEnd: () => ipcRenderer.send("pet:drag-end"),
  showMenu: () => ipcRenderer.send("pet:show-menu"),
  notifySleepState: (sleeping) => ipcRenderer.send("pet:sleep-state-changed", sleeping),
  onSetSleep: (cb) => ipcRenderer.on("pet:set-sleep", (_e, val) => cb(val)),
  onDropped: (cb) => ipcRenderer.on("pet:dropped", (_e, info) => cb(info)),
  onResetFloor: (cb) => ipcRenderer.on("pet:reset-floor", () => cb()),
  onRemind: (cb) => ipcRenderer.on("pet:remind", (_e, info) => cb(info)),
  onSayRandom: (cb) => ipcRenderer.on("pet:say-random", () => cb()),
});
