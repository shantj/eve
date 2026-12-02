// A real but synthetic, already tracked CLI product. No private conversations or user checkout.
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
const exec = promisify(execFile);
export async function makeFixture(parent) {
  const dir = join(await realpath(parent), "winter-post");
  await mkdir(dir);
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
  const put = (f, s) => writeFile(join(dir, f), s),
    get = (f) => readFile(join(dir, f));
  await git("init", "-b", "winter");
  await put(
    "catalog.json",
    JSON.stringify({
      normal: {
        greeting: "Merry Christmas",
        goal: "Learn guitar",
        privateQuestion: "private fixture",
        count: 18,
      },
      blank: { greeting: "Happy holidays", goal: "", topic: "fixture" },
    }),
  );
  await put(
    "post.cjs",
    "const {format}=require('./card.cjs');\nconst cards=require('./catalog.json');\nconst [view,id]=process.argv.slice(2);\nconsole.log(JSON.stringify(format(view,cards[id])));\n",
  );
  await put(
    "card.cjs",
    "exports.format = (view,card) => {\n  if (!card) return {error:'missing'};\n  if (view === 'private') return card;\n  return {greeting:card.greeting};\n};\n",
  );
  await put("notes.txt", "committed\n");
  await git("add", ".");
  await git("commit", "-qm", "Initial working postcard viewer");
  await put("notes.txt", "user staged notes\n");
  await git("add", "notes.txt");
  await put("notes.txt", "user staged notes\nmore unstaged\n");
  await put("scratch.txt", "untracked personal work\n");
  const cases = [
    [
      "public-goal",
      "share",
      "normal",
      "公开视图只含 greeting 和非空 goal",
      { greeting: "Merry Christmas", goal: "Learn guitar" },
    ],
    [
      "public-empty",
      "share",
      "blank",
      "公开视图没有空目标及私有话题",
      { greeting: "Happy holidays" },
    ],
    [
      "private",
      "private",
      "normal",
      "私有视图保持原样",
      {
        greeting: "Merry Christmas",
        goal: "Learn guitar",
        privateQuestion: "private fixture",
        count: 18,
      },
    ],
    ["missing", "share", "absent", "未知卡片保留原错误", { error: "missing" }],
  ];
  const checks = cases.map(([id, view, card, description, data]) => ({
    id,
    description,
    program: process.execPath,
    args: ["post.cjs", view, card],
    stdout: JSON.stringify(data) + "\n",
  }));
  const profile = {
    id: "winter-post",
    dir,
    branch: "winter",
    write: ["card.cjs"],
    read: ["post.cjs", "catalog.json"],
    checks,
  };
  const entry = {
    id: "postcard",
    description:
      "产品入口：根据 view、card 键读取原明信片并输出一份 JSON；请从需求与 catalog 设计用例。",
    program: process.execPath,
    args: ["post.cjs"],
    parameters: [
      { name: "view", values: ["share", "private"] },
      { name: "card key", values: "word" },
    ],
    output: "json",
  };
  const goal =
    "给已有 winter-post 产品的公开明信片增加下一年目标：share 时只输出 greeting，以及非空的 goal（如有）；不要输出私人提问、话题或计数。private 视图和卡片不存在时的行为保持原样。在原 CLI 入口验证全部四个登记场景。";
  const run = async (view, card) =>
    (await exec(process.execPath, ["post.cjs", view, card], { cwd: dir }))
      .stdout;
  return { profile, entry, goal, dir, git, get, put, run };
}
