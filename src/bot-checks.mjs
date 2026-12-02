import { getQuickJS } from "quickjs-emscripten";
import { isDeepStrictEqual } from "node:util";
// No host functions, network, filesystem or module loader are installed in the VM.
export async function executeExample(source, input) {
  const q = await getQuickJS(),
    r = q.newRuntime();
  r.setMemoryLimit(12 * 1024 * 1024);
  r.setMaxStackSize(256 * 1024);
  const end = Date.now() + 350;
  r.setInterruptHandler(() => Date.now() > end);
  const vm = r.newContext();
  function value(result) {
    if (result.error) {
      result.error.dispose();
      throw Error("候选执行失败、超时或返回非 JSON");
    }
    return result.value;
  }
  const handles = [];
  function keep(v) {
    handles.push(v);
    return v;
  }
  try {
    const arg = keep(
      value(
        vm.evalCode(
          "JSON.parse(" + JSON.stringify(JSON.stringify(input)) + ")",
        ),
      ),
    );
    const encode = keep(
      value(
        vm.evalCode(
          '((stringify,finite,proto,plain,arr)=> x=>{const s=stringify(x,(k,v)=>{if(v===undefined||typeof v==="function"||typeof v==="symbol"||typeof v==="number"&&!finite(v)||v!==null&&typeof v==="object"&&!arr(v)&&proto(v)!==plain&&proto(v)!==null)throw 0;return v});if(typeof s!=="string"||s.length>12000)throw 0;return s})(JSON.stringify,Number.isFinite,Object.getPrototypeOf,Object.prototype,Array.isArray)',
        ),
      ),
    );
    const fn = keep(value(vm.evalCode("(" + source + "\n)")));
    if (vm.typeof(fn) !== "function") throw Error("候选必须是函数表达式");
    const out = keep(value(vm.callFunction(fn, vm.undefined, arg)));
    const encoded = keep(value(vm.callFunction(encode, vm.undefined, out)));
    return JSON.parse(vm.getString(encoded));
  } finally {
    handles.reverse().forEach((h) => h.dispose());
    vm.dispose();
    r.dispose();
  }
}
export async function verifyArtifact(s, content, items) {
  if (
    !Array.isArray(items) ||
    items.length > 16 ||
    !s.criteria.length ||
    !s.criteria.every((c) => items.some((i) => i.criterion === c.id)) ||
    items.some((i) => !s.criteria.some((c) => c.id === i.criterion))
  )
    throw Error("QA 须覆盖每个验收编号，不得使用未登记的编号");
  const checks = [];
  for (const i of items) {
    if (
      typeof i.evidence !== "string" ||
      i.evidence.length > 3000 ||
      !i.evidence.trim()
    )
      throw Error("每条检查要有观察说明或文档原文");
    if (s.format === "document") {
      checks.push({
        criterion: i.criterion,
        quote: i.evidence,
        passed: content.includes(i.evidence),
      });
      continue;
    }
    let input, expected;
    try {
      if (
        typeof i.input !== "string" ||
        typeof i.expected !== "string" ||
        i.input.length > 12000 ||
        i.expected.length > 12000
      )
        throw Error();
      input = JSON.parse(i.input);
      expected = JSON.parse(i.expected);
    } catch {
      throw Error("QA 输入和预期必须是 JSON 文本");
    }
    try {
      const actual = await executeExample(content, input);
      checks.push({
        criterion: i.criterion,
        input,
        expected,
        actual,
        passed: isDeepStrictEqual(actual, expected),
        reason: i.evidence,
      });
    } catch (e) {
      checks.push({
        criterion: i.criterion,
        input,
        expected,
        passed: false,
        error: e.message,
      });
    }
  }
  return {
    engine: s.format === "module" ? "QuickJS-WASM" : "document-quote",
    checks,
    passed: checks.every((x) => x.passed),
  };
}
