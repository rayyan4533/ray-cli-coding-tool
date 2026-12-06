import { Box, Text, useInput } from "ink";
import TextInput from "ink-text-input";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { sessionTitle, timeAgo } from "../../agent/sessions.js";

export const PANEL_WIDTH = 38;
// Rows above the first session inside the panel: top border + "Sessions" title.
export const PANEL_LIST_OFFSET = 2;

// Which slice of the list is on screen, keeping the selected row roughly centered.
export function panelWindow(index: number, total: number, height: number) {
  // Border (2) + title (1) + help line (1) leave this many rows for sessions.
  const listRows = Math.max(height - 4, 1);
  const start = Math.max(0, Math.min(index - Math.floor(listRows / 2), total - listRows));
  return { start, listRows };
}

type Props = {
  sessions: SDKSessionInfo[];
  currentId: string | null;
  height: number;
  focused: boolean; // the list has the keyboard; otherwise the chat box does
  active: boolean; // off while a dropdown or a question owns the keys
  index: number;
  setIndex: (update: (i: number) => number) => void;
  renameDraft: string | null;
  setRenameDraft: (value: string | null) => void;
  onResume: (id: string) => void;
  onRename: (id: string, title: string) => void;
  setFocused: (focused: boolean) => void;
  onType: (text: string) => void;
};

export function SessionsPanel({
  sessions,
  currentId,
  height,
  focused,
  active,
  index,
  setIndex,
  renameDraft,
  setRenameDraft,
  onResume,
  onRename,
  setFocused,
  onType,
}: Props) {
  const selected = sessions[index];
  const renaming = renameDraft !== null;

  // Moving around the list (off while renaming, so typing "r" doesn't trigger it).
  // The panel stays open while you chat: ↑↓ always come here (the chat box ignores them)
  // and take the keyboard; Esc or just typing hands it back to the chat box. Tab closes.
  useInput(
    (input, key) => {
      if (key.upArrow || key.downArrow) {
        setFocused(true);
        if (key.upArrow) setIndex((i) => Math.max(i - 1, 0));
        else setIndex((i) => Math.min(i + 1, sessions.length - 1));
      } else if (!focused) return;
      else if (key.return && selected) onResume(selected.sessionId);
      else if (input === "r" && selected) setRenameDraft(sessionTitle(selected));
      else if (key.escape) setFocused(false);
      else if (input && !key.ctrl && !key.meta) onType(input);
    },
    { isActive: active && !renaming }
  );

  // Esc cancels a rename.
  useInput(
    (_input, key) => {
      if (key.escape) setRenameDraft(null);
    },
    { isActive: renaming }
  );

  function submitRename(value: string) {
    const title = value.trim();
    if (title && selected) onRename(selected.sessionId, title);
    setRenameDraft(null);
  }

  const { start, listRows } = panelWindow(index, sessions.length, height);
  const shown = sessions.slice(start, start + listRows);

  return (
    <Box
      flexDirection="column"
      width={PANEL_WIDTH}
      height={height}
      borderStyle="round"
      borderColor={focused ? "magenta" : "gray"}
      paddingX={1}
    >
      <Text bold color="magenta">
        Sessions
      </Text>

      <Box flexDirection="column" flexGrow={1}>
        {sessions.length === 0 && <Text dimColor>No sessions yet</Text>}
        {shown.map((s, i) => {
          const isSelected = start + i === index;
          const marker = s.sessionId === currentId ? "● " : "  ";

          if (isSelected && renaming) {
            return (
              <Box key={s.sessionId}>
                <Text color="yellow">✎ </Text>
                <TextInput value={renameDraft} onChange={setRenameDraft} onSubmit={submitRename} />
              </Box>
            );
          }

          return (
            <Box key={s.sessionId} justifyContent="space-between">
              <Text inverse={isSelected} wrap="truncate-end">
                {marker}
                {sessionTitle(s)}
              </Text>
              <Text dimColor> {timeAgo(s.lastModified)}</Text>
            </Box>
          );
        })}
      </Box>

      <Text dimColor wrap="truncate-end">
        {renaming
          ? "⏎ save · esc cancel"
          : focused
            ? "click/↑↓ · ⏎ resume · r rename · esc chat"
            : "click/↑↓ select · tab close"}
      </Text>
    </Box>
  );
}
