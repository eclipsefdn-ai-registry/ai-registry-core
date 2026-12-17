// Warnings that change what consolidation publishes: an approval left out
// for a conflicting source, a dropped publisher claim, an MCP server the
// registry deprecated or deleted, an entry left out of the ARD manifest. In GitHub Actions they become warning
// annotations, shown on the run's summary page; anywhere else they are
// ordinary warnings. Every other warning stays a plain console.warn, since
// GitHub shows only the first ten annotations of a step.

// GitHub's workflow command escaping for a message.
export function workflowCommandMessage(message: string): string {
  return message
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
}

export function annotate(message: string): void {
  if (process.env.GITHUB_ACTIONS === "true") {
    console.log(`::warning::${workflowCommandMessage(message)}`);
  } else {
    console.warn(`  WARNING: ${message}`);
  }
}
