"use client";

import { useState } from "react";

import type { ManagerDeploymentHistoryEntry } from "@/features/deployment/api/deploymentApi";
import { ManagerDeploymentHistoryItem } from "./ManagerDeploymentHistoryItem";

interface ManagerDeploymentHistoryProps {
  archiveEntries?: ManagerDeploymentHistoryEntry[];
  entries?: ManagerDeploymentHistoryEntry[];
  source?: string | null;
  timezone?: string;
}

export function ManagerDeploymentHistory({
  archiveEntries = [], entries = [], source, timezone,
}: ManagerDeploymentHistoryProps) {
  const [showAll, setShowAll] = useState(false);
  const records = [...new Map(
    [...archiveEntries, ...entries].map((entry) => [
      `${entry.revision}-${entry.completed_at}-${entry.status}`, entry,
    ]),
  ).values()].sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
  const visible = showAll ? records : records.slice(0, 10);

  return (
    <details className="mt-4 rounded-xl border border-gray-200 p-3 dark:border-slate-700" data-manager-deployment-history>
      <summary className="cursor-pointer text-sm font-semibold text-gray-800 dark:text-slate-200">
        Manager 자체 업데이트 이력 · {records.length}건
      </summary>
      <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">
        Manager 업데이트 성공·실패·자동 롤백 기록입니다. 등록된 서비스의 배포 이력이 아닙니다.
      </p>
      {records.length === 0 ? (
        <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">업데이트 기록이 없습니다.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {visible.map((entry) => (
            <ManagerDeploymentHistoryItem entry={entry} key={`${entry.revision}-${entry.completed_at}-${entry.status}`} source={source} timezone={timezone} />
          ))}
        </ol>
      )}
      {records.length > 10 ? (
        <button className="mt-3 text-xs font-semibold text-blue-700 dark:text-blue-300" data-manager-history-show-all onClick={() => setShowAll(!showAll)} type="button">
          {showAll ? "최근 10건만 보기" : `전체 ${records.length}건 보기`}
        </button>
      ) : null}
    </details>
  );
}
