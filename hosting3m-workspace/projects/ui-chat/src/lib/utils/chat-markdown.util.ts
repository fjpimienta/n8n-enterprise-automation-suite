/** Small, safe subset of Markdown for the assistant's answers: bold text and lists. It returns data, never HTML. */
export interface ChatTextSegment { text: string; bold: boolean; }
export type ChatTextBlock =
  | { type: 'text'; segments: ChatTextSegment[] }
  | { type: 'ul'; items: ChatTextSegment[][] }
  | { type: 'ol'; start: number; items: ChatTextSegment[][] };

const BULLET = /^\s*[-*•]\s+(.+)$/;
const NUMBERED = /^\s*(\d{1,4})[.)]\s+(.+)$/;
const HEADING = /^\s*#{1,6}\s+(.+?)\s*#*$/;

/** Splits `**bold**` runs. Unpaired markers stay as text. */
export function parseInline(line: string): ChatTextSegment[] {
  const segments: ChatTextSegment[] = [];
  const bold = /\*\*(?=\S)(.+?)(?<=\S)\*\*/g;
  let last = 0;
  for (const match of line.matchAll(bold)) {
    if (match.index > last) segments.push({ text: line.slice(last, match.index), bold: false });
    segments.push({ text: match[1], bold: true });
    last = match.index + match[0].length;
  }
  if (last < line.length || segments.length === 0) segments.push({ text: line.slice(last), bold: false });
  return segments;
}

/** One block per text line; consecutive list lines of the same kind form one list. Blank lines only separate blocks. */
export function parseChatMarkdown(text: string): ChatTextBlock[] {
  const blocks: ChatTextBlock[] = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const previous = blocks.at(-1);
    const bullet = BULLET.exec(line);
    if (bullet) {
      if (previous?.type === 'ul') previous.items.push(parseInline(bullet[1]));
      else blocks.push({ type: 'ul', items: [parseInline(bullet[1])] });
      continue;
    }
    const numbered = NUMBERED.exec(line);
    if (numbered) {
      const number = Number(numbered[1]);
      // A number that does not follow starts its own list, so the numbers shown are the ones the assistant wrote.
      if (previous?.type === 'ol' && number === previous.start + previous.items.length) previous.items.push(parseInline(numbered[2]));
      else blocks.push({ type: 'ol', start: number, items: [parseInline(numbered[2])] });
      continue;
    }
    const heading = HEADING.exec(line);
    blocks.push({
      type: 'text',
      segments: heading ? parseInline(heading[1]).map(s => ({ ...s, bold: true })) : parseInline(line),
    });
  }
  return blocks;
}
