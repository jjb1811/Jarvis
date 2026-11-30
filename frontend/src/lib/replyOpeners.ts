/** Instant acknowledgments shown while the model is still thinking. */

const GENERAL = [
  "Sure — I'll look into that.",
  "On it.",
  "Right away.",
  "Understood. Working on that now.",
  "Got it — one moment.",
  "Certainly.",
  "Leave that with me.",
];

const SEARCH = [
  "I'll dig into that for you.",
  "Searching for the best answer.",
  "Let me check the sources.",
  "Pulling that together now.",
];

const CODE = [
  "I'll work through the code.",
  "Analyzing that for you.",
  "Stepping through it now.",
];

const EXPLAIN = [
  "Happy to explain.",
  "I'll break that down.",
  "Let me walk you through it.",
];

const ACTION = [
  "I'll take care of that.",
  "Handling that now.",
  "Working on it.",
];

function pick(options: string[]): string {
  return options[Math.floor(Math.random() * options.length)]!;
}

/** Choose a short opener based on the user's message. */
export function pickReplyOpener(userMessage: string, deepResearch = false): string {
  const q = userMessage.toLowerCase();

  if (deepResearch) {
    return pick([
      "Running a deeper search for you.",
      "I'll research that thoroughly.",
      "Gathering sources — one moment.",
    ]);
  }

  if (/\b(search|look up|find out|what'?s the latest|news about)\b/.test(q)) {
    return pick(SEARCH);
  }
  if (/\b(code|function|bug|error|debug|implement|refactor|typescript|python)\b/.test(q)) {
    return pick(CODE);
  }
  if (/\b(explain|how does|what is|what are|why does|walk me through)\b/.test(q)) {
    return pick(EXPLAIN);
  }
  if (/\b(please|can you|could you|set up|configure|fix|write|create|make)\b/.test(q)) {
    return pick(ACTION);
  }

  return pick(GENERAL);
}
