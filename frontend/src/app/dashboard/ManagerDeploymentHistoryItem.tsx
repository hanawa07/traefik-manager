import type { ManagerDeploymentHistoryEntry } from "@/features/deployment/api/deploymentApi";
import { formatDateTime } from "@/shared/lib/dateTimeFormat";
import { MANAGER_DEPLOYMENT_FAILURE_STAGE_LABELS, MANAGER_DEPLOYMENT_STATUS_DISPLAY } from "./managerDeploymentHistoryDisplay";
import { buildManagerDeploymentLinks, getManagerDeploymentHistoryAnchor } from "./managerDeploymentLinks";

export function ManagerDeploymentHistoryItem({ entry, source, timezone }: {
  entry: ManagerDeploymentHistoryEntry;
  source?: string | null;
  timezone?: string;
}) {
  const status = MANAGER_DEPLOYMENT_STATUS_DISPLAY[entry.status];
  const links = buildManagerDeploymentLinks({ source, revision: entry.revision });
  return (
    <li className="min-w-0 rounded-lg border border-gray-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900" data-deployment-status={entry.status} id={getManagerDeploymentHistoryAnchor(entry.revision, entry.completed_at)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${status.className}`}>{status.label}</span>
        <span className="font-semibold text-gray-800 dark:text-slate-200">{entry.version}</span>
        <time className="text-gray-500 dark:text-slate-400" dateTime={entry.completed_at}>{formatDateTime(entry.completed_at, timezone)}</time>
        {links.commitUrl ? (
          <a className="font-mono text-blue-700 underline dark:text-blue-300" href={links.commitUrl} rel="noreferrer" target="_blank">{entry.revision.slice(0, 12)}</a>
        ) : null}
      </div>
      {entry.failure_reason ? (
        <p className="mt-2 break-words text-amber-800 dark:text-amber-200" data-deployment-failure-detail>
          {entry.failure_stage ? `${MANAGER_DEPLOYMENT_FAILURE_STAGE_LABELS[entry.failure_stage]} · ` : ""}{entry.failure_reason}
        </p>
      ) : null}
    </li>
  );
}
