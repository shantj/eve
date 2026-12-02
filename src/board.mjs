import { dirname, join } from "node:path";
import { readdir } from "node:fs/promises";
import { root, json } from "./files.mjs";
export const board = join(dirname(root), "board");
export async function decisionsSnapshot() {
  try {
    return await Promise.all(
      (await readdir(board))
        .filter((x) => x.endsWith(".json"))
        .sort()
        .map((x) => json(join(board, x))),
    );
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}
