import assert from "node:assert/strict";

import { evaluate, fetchJsonReadWithRetry, waitForCondition } from "./dashboard-visual-runtime.mjs";

export async function checkManagerDeploymentArchiveFixture({ cdp, timeoutMs }) {
  const response = await fetchJsonReadWithRetry(cdp, "/api/v1/docker/deployment");
  assert.equal(response.ok, true, "Manager 이력 fixture 원본 조회 실패");
  const base = {
    from_slot: "blue", to_slot: "green", active_slot: "green",
    started_at: "2026-07-01T00:00:00Z", probe_total: 5, probe_failures: 0,
    failure_stage: null, failure_reason: null, alert_request_status: "not_needed",
    alert_channel: null, alert_run_url: null, archive_sample: null,
    stage_durations_ms: { build: 999_999 },
  };
  const entries = ["success", "failed_before_switch", "rolled_back", "rollback_failed"].map((status, index) => ({
    ...base, status, version: `v1.38.${100 + index}`, revision: String(index + 1).repeat(40),
    completed_at: `2026-07-0${index + 1}T00:01:00Z`,
    ...(status === "success" ? {} : { failure_stage: "public_probe", failure_reason: `fixture ${status}` }),
  }));
  const fixture = {
    ...response.data,
    latest_version: "v0.0.1",
    update_available: false,
    settings_history_latency_monitor: {
      ...response.data.settings_history_latency_monitor,
      enabled: true, available: true, ready: false, alert_active: true,
      sample_count: 1, p95_ms: 30,
    },
    deployment_history: entries.slice(0, 2),
    deployment_history_archive: entries,
  };
  await cdp.send("Fetch.enable", {
    patterns: [{ requestStage: "Request", urlPattern: "*/api/v1/docker/deployment*" }],
  });
  try {
    const paused = cdp.waitFor("Fetch.requestPaused", timeoutMs);
    const loaded = cdp.waitFor("Page.loadEventFired", timeoutMs);
    await cdp.send("Page.reload", { ignoreCache: true });
    const request = await paused;
    await cdp.send("Fetch.fulfillRequest", {
      requestId: request.requestId, responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify(fixture)).toString("base64"),
    });
    await loaded;
  } finally {
    await cdp.send("Fetch.disable");
  }
  await waitForCondition(cdp,
    `document.querySelectorAll('[data-manager-deployment-history] li[data-deployment-status]').length === 4`,
    timeoutMs, "현재·보관 업데이트 이력을 중복 없이 표시하지 못했습니다",
  );
  const snapshot = await evaluate(cdp, `(() => {
    const history = document.querySelector('[data-manager-deployment-history]');
    const wasClosed = !history.open;
    history.querySelector('summary').click();
    const rows = [...history.querySelectorAll('li[data-deployment-status]')];
    const result = {
      wasClosed, open: history.open,
      statuses: rows.map(row => row.dataset.deploymentStatus),
      failures: history.querySelectorAll('[data-deployment-failure-detail]').length,
      timings: history.querySelectorAll('[data-deployment-duration], [data-deployment-stage-summary]').length,
      links: rows.every(row => row.querySelector('a')?.href.includes('/commit/')),
      overflow: history.scrollWidth > history.clientWidth + 1,
    };
    history.querySelector('summary').click();
    return result;
  })()`);
  assert.equal(snapshot.wasClosed, true);
  assert.equal(snapshot.open, true);
  assert.deepEqual(snapshot.statuses, ["rollback_failed", "rolled_back", "failed_before_switch", "success"]);
  assert.equal(snapshot.failures, 3, "실패·롤백 원인이 누락됐습니다");
  assert.equal(snapshot.timings, 0, "과거 시간 자료가 화면에 다시 표시됩니다");
  assert.equal(snapshot.links, true, "업데이트 커밋 링크가 누락됐습니다");
  assert.equal(snapshot.overflow, false, "업데이트 이력이 화면을 넘습니다");
  const releaseText = await evaluate(cdp, `document.body.innerText`);
  assert.match(releaseText, /릴리스와 다른 배포/, "서버 배포와 GitHub 릴리스 상태가 구분되지 않습니다");
  assert.match(releaseText, /GitHub 최신 릴리스는 v0\.0\.1/, "GitHub 릴리스와 별개라는 안내가 없습니다");
  const latency = await evaluate(cdp, `({
    banner: document.querySelector('[data-testid="manager-health-alert-banner"]')?.getAttribute('data-manager-latency-alert'),
    status: document.querySelector('[data-testid="manager-settings-history-latency-status"]')?.getAttribute('data-settings-history-latency-status'),
    text: document.body.innerText,
  })`);
  assert.equal(latency.banner, "pending", "표본 부족을 지연 확정 경고로 표시했습니다");
  assert.equal(latency.status, "sampling", "복구 확인 대기를 정상으로 표시했습니다");
  assert.match(latency.text, /이전 지연 경고의 복구 확인 대기/);
}
