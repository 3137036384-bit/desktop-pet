const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("settingsAPI", {
  get: () => ipcRenderer.invoke("settings:get"),
  saveStudyTimes: (list) => ipcRenderer.send("settings:save-study-times", list),
  setFlag: (key, value) => ipcRenderer.send("settings:set-flag", key, value),
  close: () => ipcRenderer.send("settings:close"),
  onChanged: (cb) => ipcRenderer.on("settings:changed", (_e, s) => cb(s)),
});
