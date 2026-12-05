import assert from "node:assert/strict";

import { buildDeploymentVersionDisplay } from "../frontend/src/app/dashboard/managerDeploymentVersionDisplay.ts";

const current = { enabled: true, version: "v1.38.353", updateAvailable: false };
const ahead = buildDeploymentVersionDisplay({ ...current, latestVersion: "v1.38.347" });
assert.equal(ahead.state, "post_release");
assert.equal(ahead.statusLabel, "릴리스와 다른 배포");
assert.equal(ahead.currentValue, current.version);
assert.match(ahead.releaseMessage, /v1\.38\.353.*v1\.38\.347.*별개/);

for (const latestVersion of ["v1.38.353", "1.38.353", "V1.38.353"]) {
  const same = buildDeploymentVersionDisplay({ ...current, latestVersion });
  assert.equal(same.state, "current");
  assert.equal(same.statusLabel, "업데이트 불필요");
  assert.match(same.releaseMessage, /최신 릴리스와 같습니다/);
}

const newer = buildDeploymentVersionDisplay({
  ...current, latestVersion: "v1.38.354", updateAvailable: true,
});
assert.equal(newer.state, "update");
assert.equal(newer.statusLabel, "업데이트 필요");

const commits = buildDeploymentVersionDisplay({
  ...current, version: "v1.38.347-6-gabcdef0", latestVersion: "v1.38.347",
});
assert.equal(commits.state, "post_release");
assert.equal(commits.statusLabel, "릴리즈 이후 빌드");
assert.match(commits.currentValue, /6커밋/);

assert.equal(buildDeploymentVersionDisplay({}).state, "loading");
assert.equal(buildDeploymentVersionDisplay({ ...current, enabled: false }).state, "unavailable");
assert.equal(buildDeploymentVersionDisplay({
  enabled: true, version: "v1.38.353", updateAvailable: null, latestVersionError: "GitHub unavailable",
}).state, "unknown");

console.log("Manager 배포·GitHub 릴리스 상태 구분 self-test 통과");
