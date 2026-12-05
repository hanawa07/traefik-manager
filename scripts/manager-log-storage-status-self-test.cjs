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
const { ManagerHttpLogStorageStatus } = require("../frontend/src/app/dashboard/ManagerHttpLogStorageStatus.tsx");

function render(changes = {}) {
  return renderToStaticMarkup(React.createElement(ManagerHttpLogStorageStatus, {
    storage: {
      source: "persistent", size_bytes: 800, capacity_bytes: 1_000,
      file_count: 5, max_file_count: 6, rotated_file_count: 4, ...changes,
    },
  }));
}

for (const size of [800, 1_000]) {
  const info = render({ size_bytes: size });
  assert.match(info, /data-log-warning="none"/);
  assert.match(info, /data-log-info="capacity"/);
  assert.match(info, /순환 보관 안내/);
  assert.match(info, /서버 디스크 사용률과는 다릅니다/);
  assert.doesNotMatch(info, /border-amber|data-testid="manager-http-log-storage-warning"/);
}
assert.match(render({ size_bytes: 799.9 }), /data-log-info="none"/);
for (const source of ["docker", "unavailable"]) {
  const warning = render({ source });
  assert.match(warning, new RegExp(`data-log-warning="${source}"`));
  assert.match(warning, /border-amber/);
  assert.match(warning, /data-log-info="none"/);
}
const failed = render({ write_failed: true });
assert.match(failed, /data-log-warning="write_failed"/);
assert.match(failed, /data-log-info="none"/);
assert.match(failed, /기록 또는 회전에 실패했습니다/);
assert.match(failed, /border-amber/);
assert.match(failed, /request-log-storage/);
console.log("Manager 로그 순환 보관 안내·실제 저장 장애 컴포넌트 검사 통과");
