import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { evaluateInSmokePage } from "./smoke-browser-cdp.mjs";
import { reloadPage } from "./dashboard-visual-runtime.mjs";

const snapshotExpression = `(() => {
  const text = document.body?.innerText || "";
  const path = location.pathname;
  return {
    page: path === "/dashboard/services" ? "services" : path === "/login" ? "login" : "other",
    ready: text.includes("서비스") && text.includes("Traefik 라우팅 서비스 관리"),
    blank: !text.trim(),
    documentState: document.readyState,
    dashboard: Boolean(document.querySelector("[data-visual-background]")),
    sessionRequests: performance.getEntriesByType("resource").filter(({ name }) => {
      const url = new URL(name);
      return url.origin === location.origin && url.pathname === "/api/v1/auth/me";
    }).length,
  };
})()`;

async function pollServicesPage(cdp, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const snapshot = await evaluateInSmokePage(cdp, snapshotExpression);
    if (snapshot.page === "login") {
      throw new Error("서비스 화면 대신 로그인 화면으로 이동했습니다. 세션 쿠키를 확인하세요.");
    }
    if (snapshot.page === "services" && snapshot.ready) return snapshot;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return snapshot;
    await delay(Math.min(300, remaining));
  }
}

export async function waitForServicesPage(cdp, timeoutMs) {
  let snapshot = await pollServicesPage(cdp, timeoutMs);
  if (snapshot.page === "services" && snapshot.ready) return { reloaded: false };

  // A blank document before session bootstrap can recover by reloading the same page once.
  const reloaded = snapshot.page === "services" && snapshot.documentState === "complete" &&
    snapshot.blank && !snapshot.dashboard && snapshot.sessionRequests === 0;
  if (reloaded) {
    const retryTimeoutMs = Math.min(timeoutMs, 15_000);
    await reloadPage(cdp, retryTimeoutMs);
    snapshot = await pollServicesPage(cdp, retryTimeoutMs);
    if (snapshot.page === "services" && snapshot.ready) return { reloaded: true };
  }

  const { page, documentState, blank, dashboard, sessionRequests } = snapshot;
  throw new Error(
    `서비스 화면 렌더링 대기 시간 초과 (page=${page}, document=${documentState}, ` +
      `blank=${blank}, dashboard=${dashboard}, sessionRequests=${sessionRequests}, reload=${reloaded})`,
  );
}

export async function runSmokeServicesPageSelfTest() {
  const blank = {
    page: "services",
    ready: false,
    blank: true,
    documentState: "complete",
    dashboard: false,
    sessionRequests: 0,
  };
  const ready = { ...blank, ready: true, blank: false, dashboard: true, sessionRequests: 1 };
  function fakePage(before, after = before) {
    let reloads = 0;
    return {
      get reloads() { return reloads; },
      async send(method, params) {
        if (method === "Page.reload") {
          assert.equal(params.ignoreCache, true);
          reloads += 1;
          return {};
        }
        assert.equal(method, "Runtime.evaluate");
        return { result: { value: reloads ? after : before } };
      },
      async waitFor(event) { assert.equal(event, "Page.loadEventFired"); },
    };
  }

  assert.deepEqual(await waitForServicesPage(fakePage(ready), 5), { reloaded: false });
  const recovers = fakePage(blank, ready);
  assert.deepEqual(await waitForServicesPage(recovers, 5), { reloaded: true });
  assert.equal(recovers.reloads, 1);
  const persists = fakePage(blank);
  await assert.rejects(waitForServicesPage(persists, 5), /sessionRequests=0, reload=true/);
  assert.equal(persists.reloads, 1);
  const sessionStarted = fakePage({ ...blank, sessionRequests: 1 });
  await assert.rejects(waitForServicesPage(sessionStarted, 5), /sessionRequests=1, reload=false/);
  assert.equal(sessionStarted.reloads, 0);
  const loggedOut = fakePage({ ...blank, page: "login" });
  await assert.rejects(waitForServicesPage(loggedOut, 5), /로그인 화면으로 이동/);
  assert.equal(loggedOut.reloads, 0);
}
