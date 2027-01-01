// Mirrors website/src/shellSafe.ts by hand: keep them in sync.

// Letters, digits and the punctuation IDs, names and repository URLs use, not
// starting with a `-` that would read as an option.
const SHELL_SAFE = /^[A-Za-z0-9_][A-Za-z0-9._~:/@+-]*$/;

/**
 * Whether a value from the feed can go into a command someone pastes into a
 * shell. See the website's copy for why one that can't is refused, not quoted.
 */
export function isShellSafe(value: string): boolean {
  return SHELL_SAFE.test(value);
}
