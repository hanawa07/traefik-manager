import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";

import { assertAuditPagination } from "./dashboard-visual-audit-filter-controls.mjs";
import { checkAuditRotationExportRecovery } from "./dashboard-visual-audit-rotation-recovery.mjs";

export async function runAuditNavigationSelfTest() {
  await checkPaginationSnapshot();
  const date = "2026-12-05";
  const id = "00000000-0000-4000-8000-000000000001";
  const origin = "https://manager.example.com";
  const csv = `${origin}/api/v1/audit/export.csv?event=smoke_rotation_failed&start_date=${date}&end_date=${date}`;
  const list = `${origin}/dashboard/audit?filter=smoke_rotation_failed&start_date=${date}&end_date=${date}`;
  let releaseLoad;
  const loaded = new Promise(resolve => { releaseLoad = resolve; });
  let started;
  const navigationStarted = new Promise(resolve => { started = resolve; });
  let completed = false;
  let loadWaits = 0;
  const cdp = {
    waitFor: (event) => {
      assert.equal(event, "Page.loadEventFired");
      loadWaits += 1;
      return loaded;
    },
    send: async (method, args) => {
      if (method === "Page.navigate") {
        assert.equal(args.url, list);
        started();
        return {};
      }
      assert.equal(method, "Runtime.evaluate");
      const expression = args.expression;
      let value = true;
      if (expression.includes("const rawStep")) value = { date, id, step: "smoke" };
      else if (expression.includes("const button = document.querySelector")) value = {
        clicked: true, expectedStatus: "failure", latestDate: date, latestStatus: "failure", text: "최근 실패",
        latestFailureAuditId: id, latestFailureDate: date, latestFailureStep: "smoke", latestFailureText: "최근 실패 단계: smoke",
        latestFailureHref: `${origin}/dashboard/audit?q=${id}&expand=${id}`,
        latestFailureCsvHref: csv, latestFailureCsvOk: true, latestFailureCsvCount: 1, latestFailureCsvText: "실패 날짜 CSV",
        latestFailureListHref: list, latestFailureListCount: 1, latestFailureListText: "1건 보기",
        latestFailureActionsGrouped: true, latestFailureActionsKeyboardValid: true, expectedLatestFailureCsvCount: 1,
      };
      else if (expression.includes("const count = document.querySelector")) value = {
        actual: 1, expected: 1, ok: true, text: "1건", startDate: date, endDate: date,
      };
      // The previous document can still satisfy the target DOM predicate while navigation is pending.
      return { result: { value } };
    },
  };
  const running = checkAuditRotationExportRecovery({ cdp, timeoutMs: 1000 }).then(() => { completed = true; });
  try {
    await navigationStarted;
    await setImmediate();
    assert.equal(completed, false, "새 문서 로드 전에 감사 검사 단계가 완료됐습니다");
    assert.equal(loadWaits, 1, "감사 페이지 이동의 문서 로드를 기다리지 않았습니다");
  } finally {
    releaseLoad();
    await running;
  }
}

async function checkPaginationSnapshot() {
  let busy = true;
  let page = 1;
  let calls = 0;
  const location = { search: "" };
  const size = {
    value: "50",
    dispatchEvent() { page = 1; location.search = "?page_size=100"; },
  };
  const nodes = {
    'nav[aria-label="감사 로그 페이지"]': {
      getAttribute: key => key === "data-audit-page" ? String(page) : "51",
    },
    '[data-visual-surface]': { getAttribute: () => String(busy) },
    'select[aria-label="감사 로그 페이지 크기"]': size,
    'button[aria-label="다음 감사 로그 페이지"]': {
      get disabled() { return busy || page >= Math.ceil(51 / Number(size.value)); },
      click() {
        if (this.disabled) return;
        page += 1;
        location.search = `?page=${page}`;
      },
    },
  };
  const cdp = {
    send: async (method, { expression }) => {
      assert.equal(method, "Runtime.evaluate");
      const value = runInNewContext(expression, {
        document: { querySelector: selector => nodes[selector] || nodes[`button${selector}`] },
        Event: class {}, location, URLSearchParams,
      });
      calls += 1;
      // Refetch between browser calls must not invalidate the read-and-click step.
      if (calls === 1) busy = false;
      else busy = calls === 2;
      return { result: { value } };
    },
  };
  await assertAuditPagination(cdp, 1000);
  assert.equal(size.value, "100");
}

if (process.argv[1]?.endsWith("/audit-navigation-self-test.mjs")) {
  await runAuditNavigationSelfTest();
  console.log("감사 CSV 페이지 이동 대기 회귀 검사 통과");
}
