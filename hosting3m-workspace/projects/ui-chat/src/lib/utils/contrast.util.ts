const DARK_TEXT = '#1a1a1a';
const LIGHT_TEXT = '#ffffff';

/** Black-ish or white text, whichever reads better on a `#rgb`/`#rrggbb` background. Null when the color is not hex. */
export function readableTextOn(color: string | undefined): string | null {
  const background = luminance(color ?? '');
  if (background === null) return null;
  const ratio = (text: string) => {
    const value = luminance(text)!;
    return (Math.max(value, background) + 0.05) / (Math.min(value, background) + 0.05);
  };
  return ratio(LIGHT_TEXT) >= ratio(DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

/** WCAG 2 relative luminance. */
function luminance(color: string): number | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color.trim());
  const hex = short ? short.slice(1).map(c => c + c).join('') : /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return null;
  const [r, g, b] = [0, 2, 4].map(i => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
