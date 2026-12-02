import { cp, readFile, writeFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
export async function makeFixture(parent) {
  const dir = join(await realpath(parent), "winter-journal");
  await cp(new URL("./holiday-ios/", import.meta.url), dir, {
    recursive: true,
  });
  const git = async (...args) =>
    (
      await exec(
        "/usr/bin/git",
        [
          "-c",
          "user.name=Synthetic",
          "-c",
          "user.email=synthetic@example.invalid",
          "-C",
          dir,
          ...args,
        ],
        {
          env: {
            PATH: "/usr/bin:/bin",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_OPTIONAL_LOCKS: "0",
          },
        },
      )
    ).stdout;
  const get = (f) => readFile(join(dir, f)),
    put = (f, s) => writeFile(join(dir, f), s);
  await git("init", "-b", "winter");
  await put("notes.txt", "committed\n");
  await git("add", ".");
  await git("commit", "-qm", "Initial private journal and postcard navigation");
  await put("notes.txt", "my staged work\n");
  await git("add", "notes.txt");
  await put("notes.txt", "my staged work\nmy unstaged work\n");
  await put("scratch.txt", "untracked personal work\n");
  const entry = {
    id: "ui",
    kind: "ios-ui",
    testData: "synthetic-offline",
    description:
      "Open the installed Winter Journal app at its normal home screen on a clean iPhone simulator. QA provides UI actions and visible expectations.",
    project: "WinterJournal.xcodeproj",
    scheme: "WinterJournal",
    product: "WinterJournal.app",
    bundleId: "org.eve.example.winterjournal",
    inputs: ["Journal.swift"],
  };
  return {
    dir,
    git,
    get,
    entry,
    profile: {
      id: "journal-ios",
      dir,
      branch: "winter",
      write: ["Journal.swift"],
      read: [],
      checks: [entry],
    },
    goal: "改已有 Winter Journal iPhone App。在私有年记点 Preview postcard，公开明信片应保留 Happy holidays 并显示年记里的下一年目标 Learn guitar（给公开目标加 sharedGoal 无障碍标识），但不得显示私人提问。点 Back to journal 返回后仍能看到原来的私人提问和目标。保持现有外观布局。要从 App 主页进入并在 iPhone 模拟器检查；只做这个离线合成样本，不需要真实账号、云端历史、系统分享或上架。",
  };
}
