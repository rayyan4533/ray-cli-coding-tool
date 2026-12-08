import type { ReactNode } from "react";
import { Box, Text } from "ink";
import { SIDE_WIDTH, THEME } from "./theme.js";

export type SessionUsage = { costUsd: number; turns: number; replies: number };

type Props = {
  height: number;
  title: string;
  id: string | null;
  mode: string;
  model: string;
  context: string | null;
  usage: SessionUsage;
};

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color={THEME.text}>
        {label}
      </Text>
      {children}
    </Box>
  );
}

// The right column while you chat: what this session is and what it has cost.
export function InfoPanel({ height, title, id, mode, model, context, usage }: Props) {
  return (
    <Box flexDirection="column" width={SIDE_WIDTH} height={height} backgroundColor={THEME.panel} paddingX={2} paddingY={1}>
      <Box flexDirection="column" marginBottom={1}>
        <Text bold color={THEME.text} wrap="wrap">
          {title}
        </Text>
        <Text dimColor>{id ? id.slice(0, 8) : "not started yet"}</Text>
      </Box>

      <Section label="Context">
        <Text wrap="wrap">{context ?? <Text dimColor>after the first reply</Text>}</Text>
      </Section>

      <Section label="Spent since you opened it">
        <Text>${usage.costUsd.toFixed(4)}</Text>
        <Text dimColor>
          {usage.replies} {usage.replies === 1 ? "reply" : "replies"} · {usage.turns} turns
        </Text>
      </Section>

      <Section label="Model">
        <Text color={model.includes("planning") ? "magenta" : "yellow"} wrap="truncate-end">
          {model}
        </Text>
        <Text color="green">{mode} mode</Text>
      </Section>

      <Box flexGrow={1} />
      <Text dimColor>tab        sessions list</Text>
      <Text dimColor>pgup/pgdn  scroll</Text>
      <Text dimColor>/help      commands</Text>
    </Box>
  );
}
