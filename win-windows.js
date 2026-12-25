// Cross-platform visible-window rect tracker (Windows via persistent hidden PowerShell + Win32 P/Invoke; no native build)
const { spawn } = require("child_process");

const PS_SCRIPT = `
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class WinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out int pvAttribute, int cbAttribute);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  public static string ListJson(uint selfPid) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
    var sb = new StringBuilder();
    sb.Append('[');
    bool first = true;
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
      if (GetWindowTextLength(hWnd) <= 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid == selfPid) return true;
      int cloaked = 0;
      try { if (DwmGetWindowAttribute(hWnd, 14, out cloaked, 4) == 0 && cloaked != 0) return true; } catch {}
      RECT r;
      if (!GetWindowRect(hWnd, out r)) return true;
      int w = r.Right - r.Left;
      int h = r.Bottom - r.Top;
      if (w < 220 || h < 120) return true;
      if (!first) sb.Append(',');
      first = false;
      sb.Append("{\"id\":\""); sb.Append(hWnd.ToInt64());
      sb.Append("\",\"x\":"); sb.Append(r.Left);
      sb.Append(",\"y\":"); sb.Append(r.Top);
      sb.Append(",\"w\":"); sb.Append(w);
      sb.Append(",\"h\":"); sb.Append(h);
      sb.Append('}');
      return true;
    }, IntPtr.Zero);
    sb.Append(']');
    return sb.ToString();
  }
}
"@
$selfPid = [uint32]$env:PET_SELF_PID
while ($true) {
  try {
    [Console]::Out.WriteLine([WinEnum]::ListJson($selfPid))
    [Console]::Out.Flush()
  } catch {}
  Start-Sleep -Milliseconds 1100
}
`;

class WindowTracker {
  constructor(onUpdate, toDipRect) {
    this.onUpdate = onUpdate;
    this.toDipRect = toDipRect || ((r) => r);
    this.child = null;
    this.buf = "";
    this.mockWindows = null;
    this.enabled = false;
    if (process.env.PET_MOCK_WINDOWS) {
      try { this.mockWindows = JSON.parse(process.env.PET_MOCK_WINDOWS); } catch (_) {}
    }
  }

  setMockWindows(list) {
    this.mockWindows = Array.isArray(list) ? list : null;
    if (this.enabled) {
      this.onUpdate(this.mockWindows || []);
    }
  }

  start() {
    this.enabled = true;
    if (this.mockWindows !== null) {
      this.onUpdate(this.mockWindows);
      return;
    }
    if (process.platform !== "win32") {
      this.onUpdate([]);
      return;
    }
    if (this.child) return;
    try {
      const env = Object.assign({}, process.env, { PET_SELF_PID: String(process.pid) });
      this.child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-Command", "-"], {
        env,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      this.child.stdout.setEncoding("utf8");
      this.child.stdout.on("data", (chunk) => {
        this.buf += chunk;
        let idx;
        while ((idx = this.buf.indexOf("\n")) >= 0) {
          const line = this.buf.slice(0, idx).trim();
          this.buf = this.buf.slice(idx + 1);
          if (line.startsWith("[")) {
            try {
              const raw = JSON.parse(line);
              const mapped = raw.map((w) => {
                const dip = this.toDipRect({ x: w.x, y: w.y, width: w.w, height: w.h });
                return { id: w.id, x: dip.x, y: dip.y, width: dip.width, height: dip.height };
              });
              if (this.enabled) this.onUpdate(mapped);
            } catch (_) {}
          }
        }
      });
      this.child.on("exit", () => { this.child = null; });
      this.child.on("error", () => { this.child = null; });
      this.child.stdin.write(PS_SCRIPT + "\n");
    } catch (_) {
      this.child = null;
    }
  }

  stop() {
    this.enabled = false;
    if (this.child) {
      try { this.child.kill(); } catch (_) {}
      this.child = null;
    }
    this.onUpdate([]);
  }
}

module.exports = { WindowTracker };
