import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  EXPECTED_DIR,
  consolidateFixtures,
  diffDirs,
} from "./consolidation-fixtures.js";

const update = process.argv.includes("--update");

if (update) {
  // Built next to the snapshot, so it can be renamed into place, and only
  // swapped in once the run succeeded: a failed one leaves the committed
  // snapshot as it was.
  const updatedDir = mkdtempSync(join(dirname(EXPECTED_DIR), ".expected-"));
  try {
    await consolidateFixtures(updatedDir);
    rmSync(EXPECTED_DIR, { recursive: true, force: true });
    renameSync(updatedDir, EXPECTED_DIR);
  } finally {
    rmSync(updatedDir, { recursive: true, force: true });
  }
  console.log(`\nUpdated ${EXPECTED_DIR}`);
} else {
  const actualDir = mkdtempSync(join(tmpdir(), "ai-registry-fixtures-out-"));
  try {
    await consolidateFixtures(actualDir);
    const differences = diffDirs(EXPECTED_DIR, actualDir);
    if (differences.length > 0) {
      console.error("\nThe consolidation snapshot is out of date:");
      for (const d of differences) console.error(`  ${d}`);
      console.error(
        "\nRun `npm run consolidate:fixtures -- --update` and commit the result.",
      );
      process.exitCode = 1;
    } else {
      console.log("\nThe consolidation snapshot is up to date.");
    }
  } finally {
    rmSync(actualDir, { recursive: true, force: true });
  }
}
