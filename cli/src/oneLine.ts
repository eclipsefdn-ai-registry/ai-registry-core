// Control characters other than a tab, the Unicode line and paragraph
// separators, and the characters that change the direction of text.
const UNPRINTABLE = /[^\P{Cc}\t]|[\p{Zl}\p{Zp}\p{Bidi_Control}]/gu;

/**
 * A line as it is safe to print. Names in the feed come from repositories
 * nobody here wrote, and one with a line break or an escape sequence could add
 * a line such as "Approved by" or overwrite one. Such a character is shown as
 * its `\u` escape rather than dropped, so that an odd name looks odd.
 */
export function oneLine(line: string): string {
  return line.replace(
    UNPRINTABLE,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
