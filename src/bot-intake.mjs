import { create, readRun, run, learn } from "./company.mjs";
import { goalLoop } from "./goal-loop.mjs";
import { attachmentBytes, changeMission } from "./bot-office.mjs";
// Hand off to the existing native release gates. The intake itself never claims the App is ready.
export function nativeIntake(notify) {
  const announced = new Set(),
    scheduler = notify
      ? null
      : goalLoop({
          read: readRun,
          execute: run,
          reflect: learn,
          running: new Map(),
        });
  return {
    close: () => scheduler?.stop(),
    async accept(state) {
      if (announced.has(state.id)) return;
      let id = state.nativeProject;
      if (!id) {
        id = await changeMission(state.id, async (s) => {
          if (s.phase !== "ios") return null;
          if (s.nativeProject) return s.nativeProject;
          try {
            const files = await Promise.all(
              (s.attachments || []).map(
                async (a) => new File([await attachmentBytes(s, a.id)], a.name),
              ),
            );
            const p = await create(s.goal, "model", {}, files, "", {
              purpose: s.purpose || "product",
              botTeam: s.iosBindings,
              autoDispatch: true,
              originMission: s.id,
            });
            s.nativeProject = p.id;
            return p.id;
          } catch (e) {
            s.phase = "ceo";
            if (s.staffing?.assigned) {
              s.staffing.assigned = false;
              s.members = [s.lead];
            }
            s.format = "auto";
            s.held = s.history.findLast((h) =>
              ["route", "staff"].includes(h.type),
            )?.message;
            s.question = "iOS 工作流未能接单：" + e.message;
            return null;
          }
        });
      }
      if (!id) return;
      if (notify) await notify(id);
      else scheduler.wake(id);
      announced.add(state.id);
    },
  };
}
