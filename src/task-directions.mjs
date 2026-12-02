import { join } from "node:path";
import { runDir, save, sha } from "./files.mjs";
import { optional } from "./employee-memory.mjs";
import { botDir } from "./bot-office.mjs";
import { roomDirections } from "./project-room.mjs";
// Freeze at first dispatch, including an empty snapshot. Retries reuse their original task input.
export async function taskRoomDirections(s, role, key) {
  const dir = runDir(s.id),
    path = join(dir, "room-context", role, key + ".json");
  const saved = await optional(path);
  if (saved) return saved;
  const old = await optional(
    join(dir, "employees", role, key, "assignment.json"),
  );
  const bot = s.botTeam?.[role];
  const request =
    !old && bot
      ? await optional(
          join(
            botDir(bot),
            "native",
            sha(JSON.stringify([s.id, role, key])),
            "request.json",
          ),
        )
      : null;
  const notes =
    old || request
      ? (old || request).inputs?.projectDirection || []
      : await roomDirections(s.originMission || s.id);
  await save(path, notes);
  return notes;
}
