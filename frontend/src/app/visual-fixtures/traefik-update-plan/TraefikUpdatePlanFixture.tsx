"use client";

import { TraefikUpdatePlanPanel } from "@/app/dashboard/TraefikUpdatePlanPanel";
import { ManagerDeploymentHistory } from "@/app/dashboard/ManagerDeploymentHistory";
import type { ManagerDeploymentHistoryEntry } from "@/features/deployment/api/deploymentApi";
import type { TraefikDeploymentStatus, TraefikHealth } from "@/features/traefik/api/traefikApi";

const health: TraefikHealth = {
  connected: true,
  message: "fixture",
  version: "v3.7.10",
  latest_version: "v3.7.11",
  latest_release_url: null,
  latest_release_has_security_fixes: false,
  latest_release_security_advisories: [],
  update_available: true,
  latest_version_checked_at: null,
  latest_version_error: null,
};

const deployment: TraefikDeploymentStatus = {
  enabled: true,
  message: "fixture",
  container_name: "traefik",
  current_image: `traefik@sha256:${"a".repeat(64)}`,
  target_image: `traefik@sha256:${"b".repeat(64)}`,
  current_version: "v3.7.10",
  target_version: "v3.7.11",
  update_available: true,
  compose_project: "fixture",
  compose_service: "traefik",
  compose_working_dir: `/srv/${"long-compose-directory-".repeat(6)}traefik`,
  compose_config_files: [],
  can_apply: false,
  apply_blocked_reason: "fixture",
  checks: [],
  commands: [],
};

const results = ["success", "failed_before_switch", "rolled_back", "rollback_failed"] as const;
const updates: ManagerDeploymentHistoryEntry[] = Array.from({ length: 13 }, (_, index) => ({
  status: results[index % results.length],
  from_slot: "blue", to_slot: "green", active_slot: "green",
  version: `v1.38.${index}`, revision: "a".repeat(40),
  started_at: "2026-07-01T00:00:00Z", completed_at: `2026-07-${String(index + 1).padStart(2, "0")}T00:01:00Z`,
  probe_total: 5, probe_failures: 0,
  failure_stage: index % 4 === 0 ? null : "public_probe",
  failure_reason: index % 4 === 0 ? null : "fixture rollback or update failure",
  alert_request_status: "not_needed", alert_channel: null, alert_run_url: null,
  alert_run_status: null, alert_run_conclusion: null, alert_run_checked_at: null, alert_run_error: null,
  stage_durations_ms: { build: 999_999 }, archive_sample: null,
}));

export function TraefikUpdatePlanFixture() {
  return (
    <main className="min-h-screen overflow-x-hidden bg-slate-50 p-4 dark:bg-slate-950" data-visual-fixture="traefik-update-plan">
      <TraefikUpdatePlanPanel canManage={false} deployment={deployment} health={health} />
      <ManagerDeploymentHistory archiveEntries={updates.slice(0, 4)} entries={updates} source="https://github.com/example/manager" />
    </main>
  );
}
