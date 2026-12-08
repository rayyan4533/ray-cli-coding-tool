import { useEffect, useRef, useState, type RefObject } from "react";
import { Box, Text, measureElement, useApp, useInput, useWindowSize, type DOMElement } from "ink";
import TextInput from "ink-text-input";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { createSession, type AgentSession } from "../../agent/create-session.js";
import { formatMessage } from "../../agent/message-handler.js";
import { cliModeToPermissionMode, type CliMode } from "../../agent/modes.js";
import { listProjectSessions, loadHistory, renameProjectSession, sessionTitle } from "../../agent/sessions.js";
import { MODELS, MODEL_CHOICES, OPTIMIZED, choiceLabel, findModel, type ModelChoice } from "../../config/models.js";
import { CLI_MODES, MODE_DESCRIPTIONS } from "../../config/constants.js";
import { handleSlashCommand } from "../../commands/chat.js";
import { fmt } from "../format.js";
import { contextSummary } from "../../agent/context.js";
import { TaskController, headerModel } from "../../agent/task-controller.js";
import { parsePlanCommand } from "../../agent/routing.js";
import { DROPDOWN_LIST_OFFSET, Dropdown, type DropdownItem } from "./Dropdown.js";
import { APPROVAL_CHOICES, type ApprovalLevel } from "../../agent/permissions.js";
import { PANEL_LIST_OFFSET, PANEL_WIDTH, SessionsPanel, panelWindow } from "./SessionsPanel.js";
import { useMouse } from "./use-mouse.js";
import { LOGO_ROWS, Logo } from "./Logo.js";
import { BAR_EXTRA_ROWS, Bar } from "./Bar.js";
import { InfoPanel, type SessionUsage } from "./InfoPanel.js";
import { SIDE_MIN_COLUMNS, THEME, folderLabel } from "./theme.js";
import { indentOf, toLines, type Entry } from "./transcript.js";
import { fitRows } from "./fit-rows.js";
import { OTHER, REASONS, rateLastRun } from "../../quality/rating.js";
import type { Score } from "../../quality/db.js";
import { getLastRunId } from "../../quality/report.js";
import { parseSkillCommand, skillListLines } from "../../skills/skills.js";

// A yes/no question waiting at the bottom: a tool approval or "approve this plan?".
type Approval = {
  question: string;
  yes: string; // printed after y
  no: string; // printed after n
  resolve: (approved: boolean) => void;
};

// After a plan: pick 1-3 for how to build, or 4 / n to discard.
type PlanChoice = { resolve: (level: ApprovalLevel | null) => void };

// The two header dropdowns.
type MenuKind = "mode" | "model";

const MODE_ITEMS: DropdownItem<CliMode>[] = CLI_MODES.map((m) => ({
  value: m,
  label: m,
  note: MODE_DESCRIPTIONS[m],
}));

const MODEL_ITEMS: DropdownItem<ModelChoice>[] = MODEL_CHOICES.map((c) => ({
  value: c,
  label: choiceLabel(c),
  note: c === OPTIMIZED ? "Haiku first, stronger only when checks fail" : (MODELS.find((m) => m.id === c)?.note ?? ""),
}));

const MENU_WIDTH: Record<MenuKind, number> = { mode: 60, model: 72 };

// The 🙂 rating, step by step: good or bad → a reason (or other / skip) → typed reason.
type Rating = { step: "score" } | { step: "reason"; score: Score } | { step: "other"; score: Score };

type Status = { mode: CliMode; model: string; id: string | null };

export type AppProps = {
  mode: CliMode;
  model: ModelChoice;
  resume?: string;
};

export function App({ mode, model, resume }: AppProps) {
  const { exit } = useApp();
  const { rows, columns } = useWindowSize();

  const [lines, setLines] = useState<Entry[]>([]);
  // Cost and turns of this session's replies, for the side panel.
  const [usage, setUsage] = useState<SessionUsage>({ costUsd: 0, turns: 0, replies: 0 });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [planChoice, setPlanChoice] = useState<PlanChoice | null>(null);
  const [rating, setRating] = useState<Rating | null>(null);
  const [otherDraft, setOtherDraft] = useState("");
  // How many lines up from the newest you have scrolled (0 = following the newest).
  const [scroll, setScroll] = useState(0);
  const maxScrollRef = useRef(0);
  const [status, setStatus] = useState<Status>({ mode, model: "", id: resume ?? null });
  const [menu, setMenu] = useState<MenuKind | null>(null); // which dropdown is open
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuLeft, setMenuLeft] = useState(0); // column where the open dropdown starts
  const [menuTop, setMenuTop] = useState(0); // row where it starts (it opens above the ask box)
  const [panelOpen, setPanelOpen] = useState(false);
  // While the panel is open the keyboard goes to its list or to the chat box.
  const [panelFocused, setPanelFocused] = useState(false);
  // Bumped to restart the chat box so its cursor lands at the end of text typed into the panel.
  const [inputKey, setInputKey] = useState(0);
  const [sessions, setSessions] = useState<SDKSessionInfo[]>([]);
  const [panelIndex, setPanelIndex] = useState(0);
  const [renameDraft, setRenameDraft] = useState<string | null>(null);
  // Changing this closes the current agent session and opens the chosen one.
  const [contextLine, setContextLine] = useState<string | null>(null);
  const [resumeId, setResumeId] = useState<string | undefined>(resume);

  const sessionRef = useRef<AgentSession | null>(null);
  const controllerRef = useRef<TaskController | null>(null);
  // Labels you can click (in the ask box and the footer); measured when a click arrives.
  const modeLabelRef = useRef<DOMElement>(null);
  const modelLabelRef = useRef<DOMElement>(null);
  const sessionsLabelRef = useRef<DOMElement>(null);
  const rateRef = useRef<DOMElement>(null);
  // Mode and model choice carry over when you switch sessions.
  const settingsRef = useRef({ mode, choice: model });
  // Read by the session loop, which only sees the state from when it started.
  const panelOpenRef = useRef(false);
  panelOpenRef.current = panelOpen;

  const print = (line: string) => setLines((prev) => [...prev, line]);
  // Your own message: drawn as a block with a bar on the left.
  const printUser = (text: string) => setLines((prev) => [...prev, { user: text }]);

  const syncStatus = (session: AgentSession) => {
    settingsRef.current = { mode: session.mode, choice: session.choice };
    setStatus({
      mode: session.mode,
      model: headerModel(session, controllerRef.current),
      id: session.id,
    });
  };

  const ask = (question: string, yes: string, no: string) =>
    new Promise<boolean>((resolve) => setApproval({ question, yes, no, resolve }));

  // One agent session per resumeId. Runs again whenever resumeId changes.
  useEffect(() => {
    let cancelled = false;
    const { mode, choice } = settingsRef.current;

    setLines([]);
    setScroll(0);
    setBusy(false);
    setContextLine(null);
    setUsage({ costUsd: 0, turns: 0, replies: 0 });
    void refreshSessions(); // the side panel shows this session's title

    const session = createSession(mode, choice, {
      resume: resumeId,
      ask: (toolName, preview) =>
        ask(
          `Allow ${toolName}? ${fmt.dim(preview.replace(/\s+/g, " ").slice(0, 60))}`,
          `  Allowed ${toolName}`,
          `  Denied ${toolName}`
        ),
      askYesNo: (question) => ask(fmt.tool(question.replace(/\n\s*/g, " · ")), "  Allowed", "  Refused"),
    });
    const controller = new TaskController(session, {
      print: (line) => !cancelled && print(line),
      choosePlanRun: () => new Promise((resolve) => setPlanChoice({ resolve })),
      onChange: () => !cancelled && syncStatus(session),
    });
    sessionRef.current = session;
    controllerRef.current = controller;
    syncStatus(session);

    if (resumeId) {
      loadHistory(resumeId)
        .then((history) => {
          if (cancelled) return;
          const divider = fmt.dim(`── resumed ${resumeId.slice(0, 8)} ──`);
          setLines((prev) => [...history, divider, ...prev]);
        })
        .catch(() => print(fmt.error("Could not load this session's history.")));
    }

    (async () => {
      try {
        for await (const message of session.query) {
          if (cancelled) return;
          if (message.type === "system" && message.subtype === "init") {
            session.id = message.session_id;
            syncStatus(session);
          }
          const lines = formatMessage(message, { model: session.model, mode: session.mode, showInit: false });
          for (const line of lines) print(line);
          if (message.type === "result") {
            const { total_cost_usd, num_turns } = message;
            setUsage((u) => ({ costUsd: u.costUsd + total_cost_usd, turns: u.turns + num_turns, replies: u.replies + 1 }));
          }
          const taskDone = await controller.observe(message);
          if (taskDone && !cancelled) {
            setBusy(false);
            void refreshSessions(); // keeps the session title and the sessions list current
            session.query
              .getContextUsage()
              .then((usage) => !cancelled && setContextLine(contextSummary(usage)))
              .catch(() => {});
          }
        }
      } catch (error) {
        if (!cancelled) {
          print(fmt.error(`Session error: ${error instanceof Error ? error.message : String(error)}`));
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.close();
      // A tool approval from the old session must not hang forever.
      setApproval((pending) => {
        pending?.resolve(false);
        return null;
      });
      setPlanChoice((pending) => {
        pending?.resolve(null);
        return null;
      });
      session.inputQueue.close();
      session.query.close();
    };
  }, [resumeId]);

  async function openPanel() {
    try {
      setSessions(await listProjectSessions(30));
      setPanelIndex(0);
      setRenameDraft(null);
      setPanelOpen(true);
      setPanelFocused(true);
    } catch {
      print(fmt.error("Could not list sessions."));
    }
  }

  async function refreshSessions() {
    try {
      setSessions(await listProjectSessions(30));
    } catch {
      // keep the old list
    }
  }

  // Typing while the list has the keyboard: the text goes to the chat box, the panel stays.
  function typeIntoChat(text: string) {
    setDraft((d) => d + text);
    setPanelFocused(false);
    setInputKey((k) => k + 1);
  }

  // The panel stays open after a switch (only Tab or clicking ✕ close it); you go back to chatting.
  function resumeSession(id: string) {
    setPanelFocused(false);
    if (busy) return print(fmt.error("Wait for the agent to finish before switching sessions."));
    if (id === status.id) return;
    setResumeId(id);
  }

  async function renameSession(id: string, title: string) {
    try {
      await renameProjectSession(id, title);
      setSessions(await listProjectSessions(30));
      print(fmt.mode(`Renamed to "${title}"`));
    } catch {
      print(fmt.error("Rename failed."));
    }
  }

  // Tab opens and closes the sessions panel (the only key that closes it).
  useInput(
    (_input, key) => {
      if (key.tab && !menu) togglePanel();
      if (key.pageUp) scrollBy(Math.max(middleRows - 2, 1));
      if (key.pageDown) scrollBy(-Math.max(middleRows - 2, 1));
    },
    { isActive: approval === null && planChoice === null && rating === null }
  );

  function openRating() {
    if (busy) return print(fmt.error("Wait for the agent to finish, then rate."));
    if (getLastRunId() === null) return print(fmt.dim("Nothing to rate yet: run a task first."));
    setMenu(null);
    setRating({ step: "score" });
  }

  function finishRating(score: Score, reason: string | null, note: string | null) {
    print(rateLastRun(score, reason, note));
    setRating(null);
    setOtherDraft("");
  }

  // Rating keys: 1 good / 2 bad, then a reason number, o = other, s = skip. Esc cancels.
  useInput(
    (input, key) => {
      if (!rating || rating.step === "other") return;
      if (key.escape) return setRating(null);
      if (rating.step === "score") {
        if (input === "1" || input === "g") setRating({ step: "reason", score: "good" });
        if (input === "2" || input === "b") setRating({ step: "reason", score: "bad" });
        return;
      }
      const reason = REASONS[rating.score][Number(input) - 1];
      if (reason) return finishRating(rating.score, reason, null);
      if (input === "o") return setRating({ step: "other", score: rating.score });
      if (input === "s") return finishRating(rating.score, null, null);
    },
    { isActive: rating !== null && rating.step !== "other" }
  );

  // Esc while typing your own reason goes back to the list.
  useInput(
    (_input, key) => {
      if (key.escape && rating?.step === "other") setRating({ step: "reason", score: rating.score });
    },
    { isActive: rating?.step === "other" }
  );

  // 1 / 2 / 3 picks how to build the plan; 4 or n discards it.
  useInput(
    (input) => {
      if (!planChoice) return;
      const index = Number(input) - 1;
      const picked = APPROVAL_CHOICES[index];
      if (picked) {
        print(fmt.success(`  Plan approved · ${picked.label}`));
        planChoice.resolve(picked.level);
      } else if (input === "4" || input === "n") {
        print(fmt.error("  Plan rejected"));
        planChoice.resolve(null);
      } else {
        return;
      }
      setPlanChoice(null);
    },
    { isActive: planChoice !== null }
  );

  // y / n answers a tool approval. Only active while one is waiting.
  useInput(
    (input) => {
      if (!approval || (input !== "y" && input !== "n")) return;
      const approved = input === "y";
      print(approved ? fmt.success(approval.yes) : fmt.error(approval.no));
      approval.resolve(approved);
      setApproval(null);
    },
    { isActive: approval !== null }
  );

  // Nothing said yet in this session: show the welcome screen (logo + ask box in the middle).
  const welcome = lines.length === 0;
  // The right column: the sessions list after Tab, otherwise session info on wide screens.
  const showInfo = !welcome && !panelOpen && columns >= SIDE_MIN_COLUMNS;
  const sideWidth = panelOpen || showInfo ? PANEL_WIDTH : 0;

  // Chat screen, top to bottom: 1 blank row, the conversation, the bottom box, the footer (1 row).
  // The bottom box is a Bar (a blank row above and below its content):
  // the ask box has 2 lines, the plan choice 5, a reason list 1 + reasons + 1, the rest 1.
  const bottomContent = planChoice
    ? 2 + APPROVAL_CHOICES.length
    : rating?.step === "reason"
      ? 1 + REASONS[rating.score].length + 1
      : approval || rating
        ? 1
        : 2;
  const bottomRows = bottomContent + BAR_EXTRA_ROWS;
  const middleRows = Math.max(rows - 1 - bottomRows - 1, 4);

  function scrollBy(amount: number) {
    setScroll((s) => Math.min(Math.max(s + amount, 0), maxScrollRef.current));
  }

  function togglePanel() {
    setMenu(null);
    if (panelOpen) setPanelOpen(false);
    else void openPanel();
  }

  // Open a dropdown right above its label in the ask box (or close it if it is already open).
  // The sessions panel stays open behind it.
  function toggleMenu(kind: MenuKind) {
    if (menu === kind) return setMenu(null);
    if (busy) return print(fmt.error(`Wait for the agent to finish before changing the ${kind}.`));
    const session = sessionRef.current;
    if (!session) return;
    const label = kind === "mode" ? modeLabelRef.current : modelLabelRef.current;
    const box = label ? measureElement(label) : { x: 0, y: rows - 2 };
    // Border (2) + title + help line = 4 rows around the items.
    const height = (kind === "mode" ? MODE_ITEMS.length : MODEL_ITEMS.length) + 4;
    setMenuLeft(Math.max(0, Math.min(box.x, columns - MENU_WIDTH[kind])));
    setMenuTop(Math.max(0, box.y - height - 1));
    setMenuIndex(
      kind === "mode"
        ? Math.max(CLI_MODES.indexOf(session.mode), 0)
        : Math.max(MODEL_CHOICES.indexOf(session.choice), 0)
    );
    setMenu(kind);
  }

  // Same as typing /mode: change the SDK permission mode and remember it.
  async function pickMode(mode: CliMode) {
    setMenu(null);
    const session = sessionRef.current;
    if (!session || session.mode === mode) return;
    await session.query.setPermissionMode(cliModeToPermissionMode(mode));
    session.mode = mode;
    syncStatus(session);
    print(fmt.mode(`Mode switched to ${mode} · ${MODE_DESCRIPTIONS[mode]}`));
  }

  async function pickModel(choice: ModelChoice) {
    setMenu(null);
    await controllerRef.current?.setChoice(choice);
    print(fmt.mode(`Model set to ${choice === "optimized" ? "⚡ optimized" : choice}`));
    if (choice !== "optimized") print(fmt.dim("  Escalation is off while you pick a model yourself."));
  }

  // Is the click inside this label? Measured live, so it works at any width.
  function hit(ref: RefObject<DOMElement | null>, x: number, y: number): boolean {
    if (!ref.current) return false;
    const box = measureElement(ref.current);
    return x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
  }

  // Mouse: click mode / model / 🙂 rate in the ask box, or "tab sessions" in the footer;
  // inside the panel, click a row to select it, click it again to resume; wheel moves.
  useMouse((event) => {
    if (approval || planChoice || rating) return;
    if (event.button === "left") {
      if (hit(rateRef, event.x, event.y)) return openRating();
      if (hit(modeLabelRef, event.x, event.y)) return toggleMenu("mode");
      if (hit(modelLabelRef, event.x, event.y)) return toggleMenu("model");
      if (hit(sessionsLabelRef, event.x, event.y)) return togglePanel();
    }

    if (menu) {
      if (event.button !== "left") return;
      const count = menu === "mode" ? MODE_ITEMS.length : MODEL_ITEMS.length;
      const row = event.y - menuTop - DROPDOWN_LIST_OFFSET;
      const inside = event.x >= menuLeft && event.x < menuLeft + MENU_WIDTH[menu];
      if (!inside || row < 0 || row >= count) return setMenu(null); // click outside closes it
      if (row !== menuIndex) return setMenuIndex(row);
      if (menu === "mode") void pickMode(MODE_ITEMS[row]!.value);
      else void pickModel(MODEL_ITEMS[row]!.value);
      return;
    }

    // The wheel over the conversation scrolls it; over the panel it moves the highlight.
    const panelLeft = columns - PANEL_WIDTH;
    const overPanel = panelOpen && event.x >= panelLeft;
    if (!overPanel) {
      if (event.button === "wheel-up") scrollBy(3);
      else if (event.button === "wheel-down") scrollBy(-3);
      else if (event.button === "left" && renameDraft === null) setPanelFocused(false); // back to the chat box
      return;
    }
    if (renameDraft !== null) return;
    if (event.button === "left") setPanelFocused(true);

    if (event.button === "wheel-up") return setPanelIndex((i) => Math.max(i - 1, 0));
    if (event.button === "wheel-down") return setPanelIndex((i) => Math.min(i + 1, sessions.length - 1));
    if (event.button !== "left") return;

    // The panel now runs the full height of the screen, from row 0.
    const { start, listRows } = panelWindow(panelIndex, sessions.length, rows);
    const row = event.y - PANEL_LIST_OFFSET;
    const target = start + row;
    if (row < 0 || row >= listRows || target >= sessions.length) return;

    if (target === panelIndex) resumeSession(sessions[target]!.sessionId);
    else setPanelIndex(target);
  });

  async function submit(value: string) {
    const line = value.trim();
    setDraft("");
    setScroll(0); // jump back to the newest lines
    const session = sessionRef.current;
    if (!line || busy || !session) return;

    if (line === "/sessions") return void openPanel();
    if (line === "/model") return toggleMenu("model");
    if (line === "/mode") return toggleMenu("mode");
    if (line === "/rate") return openRating();

    printUser(line);

    const controller = controllerRef.current;
    if (!controller) return;

    if (line === "/skill" || line.startsWith("/skill ")) {
      const parsed = parseSkillCommand(line);
      if ("list" in parsed) return skillListLines().forEach((l) => print(l));
      if ("error" in parsed) return print(fmt.error(parsed.error));
      setBusy(true);
      return void controller.send(parsed.task, parsed.override);
    }

    if (line === "/plan" || line.startsWith("/plan ")) {
      const parsed = parsePlanCommand(line, findModel);
      if ("error" in parsed) return print(fmt.error(parsed.error));
      setBusy(true);
      return void controller.plan(parsed.task, parsed.planner);
    }

    const result = await handleSlashCommand(line, session, print, (question) =>
      ask(question, "  Yes", "  No")
    );
    if (result === "exit") return exit();
    if (result === "handled") return syncStatus(session);

    setBusy(true);
    await controller.send(line);
  }

  // Conversation width: the left column minus its padding (2).
  const textWidth = columns - sideWidth - 2;
  // While scrolled up, one row shows how much is hidden below.
  const fitted = fitRows(toLines(lines, textWidth), scroll > 0 ? middleRows - 1 : middleRows, textWidth, scroll, indentOf);
  maxScrollRef.current = fitted.maxScroll;
  const current = sessions.find((s) => s.sessionId === status.id);
  const title = current ? sessionTitle(current) : "New session";
  const planning = status.model.includes("planning");

  // The ask box: what you type, then mode ▾ · model ▾ (click to change) and 🙂 rate.
  const askBox = (width?: number) => (
    <Bar width={width}>
      <Box>
        <TextInput
          key={inputKey}
          value={draft}
          onChange={setDraft}
          onSubmit={submit}
          focus={!menu && !(panelOpen && panelFocused) && renameDraft === null}
          placeholder={
            busy
              ? "ray is working…"
              : welcome
                ? 'Ask anything… "fix the bug on the login page"'
                : panelOpen
                  ? "Message · ↑↓ pick a session · Tab closes the list"
                  : "Message, /plan <task>, /help"
          }
        />
      </Box>
      <Box justifyContent="space-between">
        <Box>
          {busy && <Text color={THEME.accent}>⋯ working · </Text>}
          <Box ref={modeLabelRef}>
            <Text color="green">{status.mode} ▾</Text>
          </Box>
          <Text dimColor> · </Text>
          <Box ref={modelLabelRef}>
            <Text color={planning ? "magenta" : "yellow"}>
              {status.model}
              {planning ? "" : " ▾"}
            </Text>
          </Box>
        </Box>
        <Box ref={rateRef}>
          <Text dimColor>🙂 rate</Text>
        </Box>
      </Box>
    </Bar>
  );

  // A question in place of the ask box: approve a tool, approve a plan, rate a run.
  const question = planChoice ? (
    <Bar color="yellow">
      <Text color="yellow">Approve this plan? How should ray build it?</Text>
      {APPROVAL_CHOICES.map((c, i) => (
        <Text key={c.level}>
          {"  "}
          {i + 1}. {c.label}
          {c.level === "all" ? fmt.dim("  (commands run without asking)") : ""}
        </Text>
      ))}
      <Text>{"  "}4. Don't build (discard the plan)</Text>
    </Bar>
  ) : rating?.step === "score" ? (
    <Bar color="magenta">
      <Text color="magenta">
        Rate the last task:  1 👍 good   2 👎 bad   {fmt.dim("(esc cancel)")}
      </Text>
    </Bar>
  ) : rating?.step === "reason" ? (
    <Bar color="magenta">
      <Text color="magenta">{rating.score === "good" ? "👍 What went well?" : "👎 What went wrong?"}</Text>
      {REASONS[rating.score].map((reason, i) => (
        <Text key={reason}>
          {"  "}
          {i + 1}. {reason}
        </Text>
      ))}
      <Text>
        {"  "}o. other (type your own) {fmt.dim("·")} s. skip {fmt.dim("· esc cancel")}
      </Text>
    </Bar>
  ) : rating?.step === "other" ? (
    <Bar color="magenta">
      <Box>
        <Text color="magenta">Your reason: </Text>
        <TextInput
          value={otherDraft}
          onChange={setOtherDraft}
          onSubmit={(value) => {
            const note = value.trim();
            finishRating(rating.score, note ? OTHER : null, note || null);
          }}
          placeholder="what happened? (enter to save, esc to go back)"
        />
      </Box>
    </Bar>
  ) : approval ? (
    <Bar color="yellow">
      <Text color="yellow" wrap="truncate-end">
        {approval.question} (y/n)
      </Text>
    </Bar>
  ) : null;

  // Bottom line: the folder and git branch on the left, shortcuts on the right.
  const footer = (width?: number) => (
    <Box width={width} flexGrow={width ? 0 : 1} justifyContent="space-between">
      <Text dimColor wrap="truncate-end">
        {folderLabel()}
      </Text>
      <Box>
        {!welcome && !showInfo && contextLine ? <Text>{contextLine}  </Text> : null}
        <Box ref={sessionsLabelRef}>
          <Text>
            <Text bold>tab</Text>
            <Text dimColor> {panelOpen ? "close list" : "sessions"}  </Text>
          </Text>
        </Box>
        <Text>
          <Text bold>/help</Text>
          <Text dimColor> commands</Text>
        </Text>
      </Box>
    </Box>
  );

  // The right column: your sessions after Tab, otherwise this session's info.
  const side = panelOpen ? (
    <SessionsPanel
      sessions={sessions}
      currentId={status.id}
      height={rows}
      focused={panelFocused}
      active={!menu && !approval && !planChoice && !rating}
      index={panelIndex}
      setIndex={setPanelIndex}
      renameDraft={renameDraft}
      setRenameDraft={setRenameDraft}
      onResume={resumeSession}
      onRename={renameSession}
      setFocused={setPanelFocused}
      onType={typeIntoChat}
    />
  ) : showInfo ? (
    <InfoPanel
      height={rows}
      title={title}
      id={status.id}
      mode={status.mode}
      model={status.model}
      context={contextLine}
      usage={usage}
    />
  ) : null;

  // Welcome: logo and ask box in the middle of the screen (the logo hides on short screens).
  const boxWidth = Math.max(Math.min(76, columns - sideWidth - 4), 20);
  const showLogo = rows >= LOGO_ROWS + 2 + 4 + 1 + 2;

  return (
    <Box height={rows}>
      {welcome ? (
        <Box flexDirection="column" flexGrow={1} alignItems="center" justifyContent="center">
          {showLogo && (
            <Box marginBottom={2}>
              <Logo />
            </Box>
          )}
          {question ?? askBox(boxWidth)}
          {footer(boxWidth)}
        </Box>
      ) : (
        <Box flexDirection="column" flexGrow={1}>
          <Box height={1} />
          <Box flexDirection="column" height={middleRows} paddingX={1} overflow="hidden">
            {fitted.lines.map((line, i) => (
              <Box key={i} paddingLeft={indentOf(line)}>
                <Text>{line}</Text>
              </Box>
            ))}
            {fitted.newerBelow > 0 && (
              <Text color="cyan">↓ {fitted.newerBelow} newer line(s) · scroll down or PageDown</Text>
            )}
          </Box>
          <Box paddingX={1} flexDirection="column">
            {question ?? askBox()}
          </Box>
          <Box paddingX={1}>{footer()}</Box>
        </Box>
      )}
      {side}

      {/* Last, so an open dropdown draws on top of everything. */}
      {menu === "mode" && (
        <Box position="absolute" top={menuTop} left={menuLeft}>
          <Dropdown
            title="Mode"
            items={MODE_ITEMS}
            current={sessionRef.current?.mode ?? mode}
            width={MENU_WIDTH.mode}
            index={menuIndex}
            setIndex={setMenuIndex}
            onPick={(m) => void pickMode(m)}
            onClose={() => setMenu(null)}
          />
        </Box>
      )}
      {menu === "model" && (
        <Box position="absolute" top={menuTop} left={menuLeft}>
          <Dropdown
            title="Model"
            items={MODEL_ITEMS}
            current={sessionRef.current?.choice ?? model}
            width={MENU_WIDTH.model}
            index={menuIndex}
            setIndex={setMenuIndex}
            onPick={(c) => void pickModel(c)}
            onClose={() => setMenu(null)}
          />
        </Box>
      )}
    </Box>
  );
}
