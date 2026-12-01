import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

import { getSmokeRotationDetailRows } from "../frontend/src/app/dashboard/audit/audit-page-helpers/smokeRotationDetailRows.ts";
import { checkSmokeRotationAuditDetail } from "./dashboard-visual-audit-monitoring.mjs";

const failure = getSmokeRotationDetailRows("smoke_rotation_failed", {
  failure_kind: "smoke_validation",
  step: "GitHub secret 갱신 실패: TM_SMOKE_ADMIN_PASSWORD (시도 3/3)",
});
assert.deepEqual(
  failure.map(({ label, value }) => [label, value]),
  [
    ["점검 결과", "실패"],
    ["실패 유형", "로그인·API·화면 검증"],
    ["실패 Secret", "TM_SMOKE_ADMIN_PASSWORD"],
    ["시도 횟수", "3/3"],
    ["실패 단계", "GitHub secret 갱신 실패: TM_SMOKE_ADMIN_PASSWORD (시도 3/3)"],
  ],
);
assert.equal(getSmokeRotationDetailRows("smoke_rotation_succeeded", { event: "smoke_rotation_succeeded" })[0].value, "성공");
assert.deepEqual(getSmokeRotationDetailRows("service_update", {}), []);

function createDelayedAuditView(event) {
  let frame = -1;
  let open = false;
  const location = { search: "" };
  const filter = {
    textContent: "스모크 계정 점검 결과",
    click: () => { location.search = "?filter=smoke_rotation_result"; },
  };
  const detail = { textContent: "상세 보기", click: () => { open = true; } };
  const row = { querySelectorAll: () => [detail], getAttribute: () => event };
  const findRow = (selector) => frame >= 3 && event && selector.includes(event) ? row : null;
  const table = {
    getAttribute: () => frame === 2 ? "true" : "false",
    querySelector: findRow,
  };
  const document = {
    querySelectorAll: () => [filter],
    querySelector(selector) {
      if (selector === "[data-visual-surface]") return table;
      if (selector === '[data-table-scroll="audit-log"]') return { closest: () => table };
      if (selector === '[data-testid="smoke-rotation-audit-detail"]') {
        return open ? {
          textContent: event === "smoke_rotation_failed"
            ? "스모크 계정 점검 상세 점검 결과 실패 실패 단계"
            : "스모크 계정 점검 상세 점검 결과 성공",
        } : null;
      }
      return findRow(selector);
    },
  };
  return {
    async send(method, { expression }) {
      assert.equal(method, "Runtime.evaluate");
      frame += 1;
      return { result: { value: runInNewContext(expression, { document, location, URLSearchParams }) } };
    },
  };
}

for (const event of ["smoke_rotation_succeeded", "smoke_rotation_failed"]) {
  assert.equal(
    await checkSmokeRotationAuditDetail({ cdp: createDelayedAuditView(event), timeoutMs: 1000 }),
    event,
  );
}
await assert.rejects(
  checkSmokeRotationAuditDetail({ cdp: createDelayedAuditView(null), timeoutMs: 250 }),
  /스모크 계정 점검 성공 또는 실패 감사 로그를 찾지 못했습니다/,
);

console.log("스모크 계정 점검 감사 상세 self-test 통과");
