import { readFile } from "node:fs/promises";
import type { FileRead } from "./pluginTools.js";

/**
 * Reads a text file, without throwing: missing, or unreadable for any other
 * reason.
 */
export async function readText(path: string): Promise<FileRead> {
  try {
    return { kind: "read", text: await readFile(path, "utf-8") };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "missing" }
      : { kind: "unreadable", error: (error as Error).message };
  }
}
