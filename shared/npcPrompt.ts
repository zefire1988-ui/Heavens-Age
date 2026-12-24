// Text rules for the on-screen interaction prompt (the "E Talk to ..." box above the hotbar).
// The prompt is a slim centred box: a short verb line on top and the target name on the second line. The name is
// clipped with an ellipsis by CSS, so the box never leaves the screen. A word repeated at a title boundary is dropped
// ("Talk to Arena Herald Herald Tyr" -> verb "Talk to", name "Arena Herald Tyr").

/** Widest the prompt box may be, in CSS px. */
export const PROMPT_MAX_WIDTH = 230;
/** The box is never wider than this share of the viewport width. */
export const PROMPT_VIEWPORT_SHARE = 0.62;

export interface PromptText {
  /** Short action line ("Talk to"); empty for plain prompts such as "Enter Mirefen Crypt". */
  verb: string;
  /** Target name shown on the second line. */
  name: string;
}

/** Drops a word that repeats the word just before it, ignoring case and punctuation. */
export function dedupeWords(text: string): string {
  const out: string[] = [];
  for (const w of text.trim().split(/\s+/)) {
    if (!w) continue;
    const prev = out[out.length - 1];
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (prev !== undefined && w.length > 1 && norm(prev) === norm(w)) continue;
    out.push(w);
  }
  return out.join(' ');
}

/** Joins a role title and a person name, never repeating the shared word: "Arena Herald" + "Herald Tyr" -> "Arena Herald Tyr". */
export function joinTitleName(title: string, name: string): string {
  return dedupeWords(`${title} ${name}`);
}

/** Splits a prompt label into the verb line and the name line. */
export function promptText(text: string): PromptText {
  const t = text.trim();
  const m = /^Talk to (.+)$/i.exec(t);
  if (m) return { verb: 'Talk to', name: dedupeWords(m[1]) };
  return { verb: '', name: dedupeWords(t) };
}

/** Widest the box may be at a viewport width: at most 230 px and at most 62% of the screen. */
export function promptMaxWidth(vw: number): number {
  return Math.min(PROMPT_MAX_WIDTH, Math.floor(vw * PROMPT_VIEWPORT_SHARE));
}

/** Horizontal extent (left, right) of the centred prompt box at a viewport width, for a given content width. */
export function promptBoxAt(vw: number, contentWidth: number): { left: number; right: number; width: number } {
  const width = Math.min(promptMaxWidth(vw), Math.max(0, contentWidth));
  const left = (vw - width) / 2;
  return { left, right: left + width, width };
}
