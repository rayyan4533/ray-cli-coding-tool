import type { ReactNode } from "react";
import { Box } from "ink";
import { THEME } from "./theme.js";

// Rows a Bar adds around its content: one blank row above and one below.
export const BAR_EXTRA_ROWS = 2;

// A dark block with a coloured bar on its left edge: the ask box, questions, menus.
export function Bar({ color = THEME.accent, width, children }: { color?: string; width?: number; children: ReactNode }) {
  return (
    <Box
      flexDirection="column"
      width={width}
      borderStyle="bold"
      borderTop={false}
      borderRight={false}
      borderBottom={false}
      borderColor={color}
      backgroundColor={THEME.panel}
      paddingX={1}
      paddingY={1}
    >
      {children}
    </Box>
  );
}
