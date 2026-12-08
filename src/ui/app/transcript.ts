import chalk from "chalk";
import { stripVTControlCharacters } from "node:util";
import { THEME } from "./theme.js";

// One thing in the conversation: a finished line of output, or a message you sent.
// Your messages are drawn as a block, so they are kept apart until the width is known.
export type Entry = string | { user: string };

// Break text into rows of at most `width` characters, at spaces when possible.
export function wrap(text: string, width: number): string[] {
  const rows: string[] = [];
  for (const paragraph of text.split("\n")) {
    let row = "";
    for (const word of paragraph.split(" ")) {
      let rest = word;
      while (rest.length > width) {
        // A word longer than the row: cut it.
        if (row) rows.push(row);
        rows.push(rest.slice(0, width));
        rest = rest.slice(width);
        row = "";
      }
      if (!row) row = rest;
      else if (row.length + 1 + rest.length <= width) row += ` ${rest}`;
      else {
        rows.push(row);
        row = rest;
      }
    }
    rows.push(row);
  }
  return rows;
}

// Your message: an accent bar on the left, a dark background, a blank row above and below.
function userBlock(text: string, width: number): string[] {
  const inner = Math.max(width - 3, 10); // "┃" + one space each side
  const bar = chalk.hex(THEME.accent)("┃");
  const row = (content: string) => bar + chalk.bgHex(THEME.panel).hex(THEME.text)(` ${content.padEnd(inner)} `);
  return ["", row(""), ...wrap(text, inner).map(row), row(""), ""];
}

// Everything as screen lines.
export function toLines(entries: Entry[], width: number): string[] {
  return entries.flatMap((entry) => (typeof entry === "string" ? entry.split("\n") : userBlock(entry.user, width)));
}

// Output is drawn indented (wrapped rows too), so your messages' bars stand out on the left.
export const OUTPUT_INDENT = 2;
export function indentOf(line: string): number {
  return stripVTControlCharacters(line).startsWith("┃") ? 0 : OUTPUT_INDENT;
}
