// cli/src/shellSafe.ts mirrors this file by hand: change both.

// Letters, digits and the punctuation IDs, names and repository URLs use, not
// starting with a `-` that would read as an option.
const SHELL_SAFE = /^[A-Za-z0-9_][A-Za-z0-9._~:/@+-]*$/;

/**
 * Whether a value from the feed can go into a command someone pastes into a
 * shell. Folder names and marketplace files come from repositories nobody here
 * wrote, and a `;` is valid in a URL, so a value can hold a second command. A
 * command with one that fails this is left out rather than quoted, since
 * quoting differs between shells.
 */
export function isShellSafe(value: string): boolean {
  return SHELL_SAFE.test(value);
}
