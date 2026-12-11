/**
 * Comment moderation utilities: profanity detection + spam heuristics.
 *
 * The server enforces the same rules (see migration 20271112120000_comment_moderation.sql);
 * this module mirrors them so the UI can give instant feedback before hitting the DB.
 */

// Common English profanity - kept deliberately short and broad. The DB table
// (comment_banned_words) is the source of truth; this list must stay in sync.
const RAW_PROFANITY_WORDS = [
  'fuck',
  'shit',
  'bitch',
  'cunt',
  'asshole',
  'bastard',
  'dick',
  'cock',
  'piss',
  'whore',
  'slut',
  'damn',
  'hell',
  'crap',
  'douche',
  'twat',
  'wanker',
  'arsehole',
  'motherfucker',
  'bullshit',
] as const;

// Leetspeak / obfuscation substitutions applied during normalization.
// Keys are the obfuscated chars, values are the letters they represent.
const LEET_MAP: Record<string, string> = {
  '4': 'a',
  '@': 'a',
  '8': 'b',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '0': 'o',
  '5': 's',
  '$': 's',
  '7': 't',
  '+': 't',
  '9': 'g',
  '6': 'g',
  'v': 'u', // "fvck" → "fuck"
};

/**
 * Normalizes text for profanity matching:
 * - lowercases
 * - NFD + strip combining marks (diacritics)
 * - replaces common leetspeak digits/symbols with letters
 * - removes zero-width chars (ZWJ, ZWNJ, etc.)
 */
function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .replace(/\u200c/g, '')      // ZWNJ
    .replace(/\u200d/g, '')      // ZWJ
    .replace(/\ufeff/g, '')      // BOM
    .replace(/[4@831!05$7+96v]/g, (ch) => LEET_MAP[ch] ?? ch);
}

/**
 * Builds a single regex that matches any banned word as a whole "word".
 * A "word" boundary here is: start/end of string, or a non-letter/digit on either side.
 * This avoids false positives like "class" containing "ass".
 *
 * The pattern is cached after first build.
 */
let WORD_BOUNDARY_REGEX: RegExp | null = null;

function buildWordBoundaryRegex(): RegExp {
  if (WORD_BOUNDARY_REGEX) return WORD_BOUNDARY_REGEX;

  // Escape any regex metacharacters in the words (none in our list, but safe).
  const escaped = RAW_PROFANITY_WORDS.map((w) =>
    w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  // `(?:^|[^\\p{L}\\p{N}])` = start or non-letter/digit before
  // `(?:[^\\p{L}\\p{N}]|$)` = non-letter/digit after or end
  // Using unicode property escapes (supported in modern JS envs).
  const pattern = `(?:^|[^\\p{L}\\p{N}])(?:${escaped.join('|')})(?:[^\\p{L}\\p{N}]|$)`;
  WORD_BOUNDARY_REGEX = new RegExp(pattern, 'u');
  return WORD_BOUNDARY_REGEX;
}

/**
 * Returns true if the text contains any banned profanity word.
 * Matching is case-insensitive, accent/leet tolerant, and word-boundary aware.
 */
export function hasProfanity(text: string): boolean {
  if (!text) return false;
  const normalized = normalizeForMatch(text);
  return buildWordBoundaryRegex().test(normalized);
}

/**
 * Spam heuristic: returns true if the exact same text was already posted
 * by the same user on the same target (climb or profile). Intended for
 * client-side fast feedback; the DB enforces it authoritatively.
 *
 * The check is a simple string equality on the trimmed body.
 */
export function isDuplicateComment(
  previousBodies: string[],
  newBody: string,
): boolean {
  const trimmed = newBody.trim();
  return previousBodies.some((b) => b.trim() === trimmed);
}

/** Export the raw list for tests / sync verification. */
export { RAW_PROFANITY_WORDS as PROFANITY_WORDS };