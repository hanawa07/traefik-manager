import assert from "node:assert/strict";

import { evaluate, navigateAndWait } from "./dashboard-visual-runtime.mjs";
import { loginSessionCookies } from "./smoke-session-auth.mjs";

export async function useOptionalAdminSession({ baseUrl, cdp, timeoutMs }) {
  const credentials = resolveOptionalAdminCredentials();
  if (!credentials) return false;
  const cookies = await loginSessionCookies(baseUrl, credentials.username, credentials.password);
  await cdp.send("Network.clearBrowserCookies");
  for (const cookie of cookies) await cdp.send("Network.setCookie", { url: baseUrl, ...cookie });
  await evaluate(cdp, `localStorage.removeItem("auth")`);
  await navigateAndWait(cdp, `${baseUrl}/dashboard/settings`, timeoutMs);
  return true;
}

function resolveOptionalAdminCredentials(env = process.env) {
  const username = env.TM_SMOKE_ADMIN_USERNAME;
  const password = env.TM_SMOKE_ADMIN_PASSWORD;
  if (!username && !password) return null;
  if (!username || !password) throw new Error("TM_SMOKE_ADMIN_USERNAME과 TM_SMOKE_ADMIN_PASSWORD를 함께 지정해야 합니다");
  return { username, password };
}

export function runAdminSessionSelfTest() {
  assert.equal(resolveOptionalAdminCredentials({}), null);
  assert.deepEqual(resolveOptionalAdminCredentials({ TM_SMOKE_ADMIN_USERNAME: "admin", TM_SMOKE_ADMIN_PASSWORD: "test" }), { username: "admin", password: "test" });
  assert.throws(() => resolveOptionalAdminCredentials({ TM_SMOKE_ADMIN_USERNAME: "admin" }), /함께 지정/);
}
