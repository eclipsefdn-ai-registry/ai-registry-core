import { createInterface } from "node:readline/promises";

/**
 * Asks a yes/no question, defaulting to no. Input that closes before an
 * answer, as Ctrl-D and Ctrl-C do, is a no too.
 */
export async function confirm(
  question: string,
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
): Promise<boolean> {
  const answer = await ask(`${question} [y/N] `, input, output);
  return answer !== undefined && /^y(es)?$/i.test(answer.trim());
}

/**
 * Asks a question and resolves to the line answered, or to undefined when the
 * input closes before an answer, as Ctrl-D and Ctrl-C do: depending on the
 * Node version, readline either rejects the pending question with ABORT_ERR
 * or leaves it pending forever, and neither may reach the user.
 */
export async function ask(
  question: string,
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
): Promise<string | undefined> {
  const rl = createInterface({ input, output });
  const closed = new Promise<undefined>((resolve) =>
    rl.once("close", () => resolve(undefined)),
  );
  try {
    return await Promise.race([rl.question(question), closed]);
  } catch (error) {
    if ((error as { code?: unknown }).code === "ABORT_ERR") return undefined;
    throw error;
  } finally {
    rl.close();
  }
}
