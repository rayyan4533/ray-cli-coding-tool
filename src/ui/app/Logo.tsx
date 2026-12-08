import { Box, Text } from "ink";
import { Avatar, AVATAR_ROWS } from "./Avatar.js";
import { THEME } from "./theme.js";

// "ray" in big block letters: "ra" grey, "y" white (two-tone, like a wordmark).
const WORD: [string, string][] = [
  ["█▀▀█ █▀▀█ ", "█  █"],
  ["█▄▄▀ █▄▄█ ", "█▄▄█"],
  ["█  █ █  █ ", "▄▄▄█"],
];

export const LOGO_ROWS = AVATAR_ROWS + 1 + WORD.length;

// The welcome screen's centre piece: your avatar above the wordmark.
export function Logo() {
  return (
    <Box flexDirection="column" alignItems="center">
      <Avatar />
      <Box height={1} />
      {WORD.map(([grey, white], i) => (
        <Text key={i} bold>
          <Text color={THEME.muted}>{grey}</Text>
          <Text color={THEME.text}>{white}</Text>
        </Text>
      ))}
    </Box>
  );
}
