const assert = require("node:assert/strict");
const path = require("node:path");
process.env.NODE_ENV = "production";
require("../frontend/node_modules/sucrase/register");
require("../frontend/node_modules/tsconfig-paths").register({
  baseUrl: path.resolve(__dirname, "../frontend"), paths: { "@/*": ["src/*"] },
});
const React = require("../frontend/node_modules/react");
global.React = React;
const { renderToStaticMarkup } = require("../frontend/node_modules/react-dom/server");
const { ManagerHealthAlertBanner } = require("../frontend/src/app/dashboard/ManagerHealthAlertBanner.tsx");
const { ManagerHttpMonitoringStatus } = require("../frontend/src/app/dashboard/ManagerHttpMonitoringStatus.tsx");

const monitor = {
  enabled: true, available: true, ready: false, alert_active: true,
  checked_at: "2026-12-06T00:00:00Z", last_alert_at: "2026-12-05T23:00:00Z",
  path: "/api/v1/settings/test-history", window_minutes: 60,
  sample_count: 1, minimum_sample_count: 5, p95_ms: 30, threshold_ms: 750,
};
function render(changes = {}) {
  const value = { ...monitor, ...changes };
  return {
    banner: renderToStaticMarkup(React.createElement(ManagerHealthAlertBanner, {
      deployment: { settings_history_latency_monitor: value },
    })),
    status: renderToStaticMarkup(React.createElement(ManagerHttpMonitoringStatus, { latencyMonitor: value })),
  };
}

const pending = render();
assert.match(pending.banner, /data-manager-latency-alert="pending"/);
assert.match(pending.banner, /border-amber-300/);
assert.match(pending.banner, /복구 확인 대기/);
assert.match(pending.status, /data-settings-history-latency-status="sampling"/);
assert.match(pending.status, /이전 지연 경고/);

const unavailable = render({ available: false, ready: true });
assert.match(unavailable.banner, /data-manager-latency-alert="pending"/);
assert.match(unavailable.banner, /로그 확인 불가/);
assert.match(unavailable.status, /data-settings-history-latency-status="unavailable"/);

const breached = render({ ready: true, sample_count: 5, p95_ms: 900 });
assert.match(breached.banner, /data-manager-latency-alert="breached"/);
assert.match(breached.banner, /border-rose-300/);
assert.match(breached.status, /data-settings-history-latency-status="breached"/);

for (const ready of [false, true]) {
  const normal = render({ alert_active: false, ready });
  assert.equal(normal.banner, "");
  assert.match(normal.status, new RegExp(`data-settings-history-latency-status="${ready ? "healthy" : "sampling"}"`));
}
assert.equal(render({ enabled: false }).banner, "");
console.log("Manager 지연 경고·표본 부족·복구 대기 실제 컴포넌트 검사 통과");
