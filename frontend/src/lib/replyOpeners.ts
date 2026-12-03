/** Instant acknowledgments shown while the model is still thinking. */

const GENERAL = [
  "No problem, sir — I'll look into that now.",
  "Certainly, sir. Give me a moment to work that out.",
  "Understood. I'll get onto that for you right away.",
  "Of course. Let me look into that now.",
  "Right away, sir. I'll take care of that.",
  "Sure thing — working on that for you now.",
  "Leave that with me, sir. One moment.",
];

const SEARCH = [
  "No problem, sir — I'll dig into that for you now.",
  "Certainly. Searching for the best answer for you.",
  "Of course. Let me check the sources and get back to you.",
  "I'll pull that together for you now, sir.",
];

const CODE = [
  "No problem, sir — I'll work through the code now.",
  "Certainly. Analyzing that for you.",
  "Understood. Stepping through it carefully now.",
];

const EXPLAIN = [
  "Of course, sir — happy to explain that.",
  "Certainly. I'll break that down for you now.",
  "No problem. Let me walk you through it.",
];

const ACTION = [
  "No problem, sir — I'll take care of that now.",
  "Certainly. Handling that for you right away.",
  "Understood. Working on it now, sir.",
];

function pick(options: string[]): string {
  return options[Math.floor(Math.random() * options.length)]!;
}

/** Choose a short opener based on the user's message. */
export function pickReplyOpener(userMessage: string, deepResearch = false): string {
  const q = userMessage.toLowerCase();

  if (deepResearch) {
    return pick([
      "No problem, sir — running a deeper search for you now.",
      "Certainly. I'll research that thoroughly for you.",
      "Understood. Gathering sources — one moment, sir.",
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
