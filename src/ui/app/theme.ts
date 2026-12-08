import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { sep } from "node:path";

// Exact colours, so every terminal theme shows the same look.
export const THEME = {
  panel: "#1c1c1c", // background of the ask box, your messages and the side panel
  accent: "#5c9cf5", // the bar on the left of the ask box and your messages
  muted: "#808080", // the grey half of the logo
  text: "#ffffff",
} as const;

// Width of the right column (session info, or the sessions list after Tab).
export const SIDE_WIDTH = 38;
// Below this many columns the session info is hidden, so the chat keeps its room.
export const SIDE_MIN_COLUMNS = 100;

// "~/…/cli-code-a/ray-cli:main" for the footer, like a shell prompt.
export function folderLabel(cwd = process.cwd()): string {
  const home = homedir();
  let path = cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd;
  const parts = path.split(sep);
  if (path.length > 40 && parts.length > 3) path = `…${sep}${parts.slice(-2).join(sep)}`;
  const branch = gitBranch(cwd);
  return branch ? `${path}:${branch}` : path;
}

function gitBranch(cwd: string): string | null {
  try {
    const out = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.toString().trim() || null;
  } catch {
    return null; // not a git folder
  }
}
