import assert from "node:assert/strict";

import { checkManagerDeploymentArchiveFixture } from "./dashboard-visual-manager-deployment-fixture.mjs";
import { evaluate } from "./dashboard-visual-runtime.mjs";

export async function checkManagerDeploymentHistory({ cdp, timeoutMs }) {
  const snapshot = await evaluate(cdp, `(() => {
    const history = document.querySelector('[data-manager-deployment-history]');
    return {
      exists: history instanceof HTMLDetailsElement,
      open: history?.open,
      title: history?.querySelector('summary')?.textContent,
      obsoleteControls: document.querySelectorAll(
        '[data-manager-deployment-bottleneck-status], [data-history-filter], [data-deployment-duration], [data-deployment-stage-summary]'
      ).length,
    };
  })()`);
  assert.equal(snapshot.exists, true, "Manager 업데이트 이력이 없습니다");
  assert.equal(snapshot.open, false, "Manager 업데이트 이력이 기본으로 펼쳐져 있습니다");
  assert.match(snapshot.title, /Manager 자체 업데이트 이력/);
  assert.equal(snapshot.obsoleteControls, 0, "폐지된 배포 시간·병목 UI가 남아 있습니다");
  await checkManagerDeploymentArchiveFixture({ cdp, timeoutMs });
  return true;
}
