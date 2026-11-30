/** Text helpers shared between the message renderer and voice output. */

/** Remove <think> reasoning blocks so they are neither shown nor spoken. */
export function stripThinkTags(text: string): string {
  let cleaned = text.replace(/<think>[\s\S]*?<\/think>\s*/gi, '');
  cleaned = cleaned.replace(/^[\s\S]*?<\/think>\s*/i, '');
  return cleaned.trim();
}

/**
 * First complete sentence suitable for early TTS while the rest streams.
 * Returns null until a sentence boundary (or a long clause) is available.
 */
export function extractFirstSpeakableSentence(text: string): string | null {
  const cleaned = toSpeakableText(text);
  if (!cleaned) return null;

  const match = cleaned.match(/^(.+?[.!?])(\s|$)/);
  if (match && match[1].length >= 12) {
    return match[1].trim();
  }

  // Long clause without terminal punctuation yet — start speaking after ~12 words
  const words = cleaned.split(/\s+/);
  if (words.length >= 12) {
    return words.slice(0, 12).join(' ').replace(/[,:;]?$/, '') + '.';
  }

  return null;
}

/** Remainder of speakable text after an already-spoken lead sentence. */
export function speakableRemainder(fullText: string, alreadySpoken: string): string {
  const full = toSpeakableText(fullText);
  const lead = alreadySpoken.trim();
  if (!lead) return full;
  if (full.startsWith(lead)) {
    return full.slice(lead.length).replace(/^[\s.]+/, '').trim();
  }
  // Fuzzy: drop first sentence of full if it roughly matches lead
  const first = extractFirstSpeakableSentence(full);
  if (first && full.startsWith(first)) {
    return full.slice(first.length).replace(/^[\s.]+/, '').trim();
  }
  return full;
}

/**
 * Turn a (usually markdown) answer into text that sounds right when read aloud: no emphasis
 * markers, heading hashes, list bullets, link syntax, bare URLs or emoji, code blocks replaced
 * by a short note, and a pause after lines that lack final punctuation.
 */
export function toSpeakableText(text: string): string {
  let t = stripThinkTags(text);
  t = t.replace(/```[\s\S]*?```/g, ' (code block omitted). ');
  t = t.replace(/`([^`]*)`/g, '$1');
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  t = t.replace(/https?:\/\/\S+/g, '');
  t = t.replace(/^\s{0,3}#{1,6}\s*/gm, '');
  t = t.replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '');
  t = t.replace(/\*{1,3}|~~/g, '');
  t = t.replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '');
  t = t.replace(/[\p{Extended_Pictographic}️‍]/gu, '');
  const lines = t
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const sentences =
    lines.length > 1 ? lines.map((l) => (/[.!?:;]$/.test(l) ? l : `${l}.`)) : lines;
  return sentences.join(' ').replace(/\s{2,}/g, ' ').trim();
}
