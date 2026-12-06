import { useEffect, useRef } from "react";
import { spawn } from "node:child_process";
import { useStdin, useStdout } from "ink";

export type MouseButton = "left" | "wheel-up" | "wheel-down" | "other";

export type MouseEvent = {
  x: number; // 0-based column
  y: number; // 0-based row
  button: MouseButton;
};

// Turn on mouse reporting (1000) in SGR format (1006), and back off.
const MOUSE_ON = "\x1b[?1000h\x1b[?1006h";
const MOUSE_OFF = "\x1b[?1006l\x1b[?1000l";

// SGR mouse report: ESC [ < button ; column ; row  then M (press) or m (release)
const SGR_MOUSE = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
// The start of a report that was cut off at the end of a chunk.
const SGR_PARTIAL = /\x1b(\[(<[\d;]*)?)?$/;

function toButton(code: number): MouseButton {
  if (code === 0) return "left";
  if (code === 64) return "wheel-up";
  if (code === 65) return "wheel-down";
  return "other";
}

// Pull the clicks out of a chunk of stdin. A report can arrive split over two chunks
// (common on Windows), so the unfinished tail is handed back to glue onto the next one.
export function parseMouse(chunk: string): { events: MouseEvent[]; rest: string } {
  const events: MouseEvent[] = [];
  let end = 0;
  for (const match of chunk.matchAll(SGR_MOUSE)) {
    end = match.index + match[0].length;
    if (match[4] === "m") continue; // ignore button releases
    events.push({ x: Number(match[2]) - 1, y: Number(match[3]) - 1, button: toButton(Number(match[1])) });
  }
  const rest = chunk.slice(end).match(SGR_PARTIAL)?.[0] ?? "";
  return { events, rest };
}

// Windows: Node's raw mode (libuv) reads the console key by key and throws mouse
// records away, so clicks never reach stdin. With the console's "virtual terminal
// input" flag (0x200) on, Windows Terminal, conhost and mintty (via ConPTY) send them
// as the same ESC[<… text as everywhere else. Node can't call SetConsoleMode itself,
// so a short PowerShell child that shares our console sets the flag.
// libuv puts the old mode back when raw mode ends, so nothing is left behind.
const VT_INPUT_SCRIPT = `
$k = Add-Type -Name C -Namespace RayMouse -PassThru -MemberDefinition '
[DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int n);
[DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m);
[DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);'
$h = $k::GetStdHandle(-10); $m = 0
if ($k::GetConsoleMode($h, [ref]$m)) { [void]$k::SetConsoleMode($h, $m -bor 0x200) }`;

export function enableWindowsVtInput(): void {
  if (process.platform !== "win32" || !process.stdin.isTTY) return;
  try {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", VT_INPUT_SCRIPT], {
      stdio: ["inherit", "ignore", "ignore"], // inherit = same console input as ours
      windowsHide: true,
    });
    child.on("error", () => {}); // no PowerShell: keyboard still works, just no mouse
  } catch {
    // Same: the mouse is a bonus, never a reason to crash.
  }
}

export function useMouse(onEvent: (event: MouseEvent) => void): void {
  const { stdin } = useStdin();
  const { stdout } = useStdout();

  // Always call the latest handler without re-subscribing on every render.
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    const turnOff = () => stdout.write(MOUSE_OFF);
    stdout.write(MOUSE_ON);
    // Runs after Ink switched raw mode on (child effects first), so the flag sticks.
    enableWindowsVtInput();
    // If the process dies without unmounting, still give the terminal its mouse back.
    process.once("exit", turnOff);

    let pending = "";
    const onData = (data: Buffer | string) => {
      const { events, rest } = parseMouse(pending + String(data));
      pending = rest;
      for (const event of events) handlerRef.current(event);
    };

    stdin.on("data", onData);
    return () => {
      stdin.removeListener("data", onData);
      process.removeListener("exit", turnOff);
      turnOff();
    };
  }, [stdin, stdout]);
}
