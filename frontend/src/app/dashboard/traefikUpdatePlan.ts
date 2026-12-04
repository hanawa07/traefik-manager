import type { TraefikDeploymentStatus, TraefikHealth } from "@/features/traefik/api/traefikApi";

export type TraefikUpdateRisk = "low" | "medium" | "high" | "unknown";

export interface TraefikUpdateCommand {
  label: string;
  description: string;
  command: string;
}

export interface TraefikUpdatePlan {
  currentVersion: string;
  latestVersion: string;
  risk: TraefikUpdateRisk;
  riskLabel: string;
  securityUpdate: boolean;
  summary: string;
  checks: string[];
  commands: TraefikUpdateCommand[];
  canApply: boolean;
  digestPinned: boolean;
  applyBlockedReason: string | null;
  composeWorkingDir: string | null;
  currentImage: string | null;
  targetImage: string | null;
  rollbackNote: string;
}

export function buildTraefikUpdatePlan(
  health?: TraefikHealth,
  deployment?: TraefikDeploymentStatus,
): TraefikUpdatePlan | null {
  if (!health?.update_available || !health.version || !health.latest_version) return null;

  const currentVersion = deployment?.current_version || health.version;
  const latestVersion = deployment?.target_version || health.latest_version;
  const risk = getUpdateRisk(currentVersion, latestVersion);
  const securityUpdate = health.latest_release_has_security_fixes === true;
  const securityAdvisories = health.latest_release_security_advisories || [];
  const digestPinned = deployment?.current_image?.includes("@") === true;
  const dynamicChecks = deployment?.checks.map((check) => `${check.label}: ${check.message}`);
  const dynamicCommands = deployment?.commands;
  const checks = dynamicChecks?.length ? dynamicChecks : [
    "업데이트 전 라우터, 인증서, 서비스 헬스 상태가 모두 정상인지 확인합니다.",
    "Traefik 컨테이너의 현재 이미지 태그와 compose 위치를 먼저 기록합니다.",
    "인증서 저장소(acme.json)와 Traefik 정적 설정 파일을 백업한 뒤 진행합니다.",
    "업데이트 후 대시보드의 라우터/인증서/서비스 헬스 상태를 다시 확인합니다.",
  ];
  if (securityUpdate) {
    checks.unshift(
      securityAdvisories.length
        ? `공식 보안 권고: ${securityAdvisories.join(", ")} 수정이 포함되어 있습니다.`
        : "공식 릴리스 노트에 보안 수정이 포함되어 있습니다.",
    );
  }

  return {
    currentVersion,
    latestVersion,
    risk,
    riskLabel: securityUpdate && risk === "low" ? "보안 패치" : getRiskLabel(risk),
    securityUpdate,
    summary: getSummary(risk, currentVersion, latestVersion, securityUpdate, securityAdvisories.length),
    checks,
    commands: dynamicCommands?.length ? dynamicCommands : [
      {
        label: "현재 이미지 확인",
        description: "롤백에 필요한 기존 Traefik 이미지 태그를 확인합니다.",
        command: "docker inspect traefik --format '{{.Config.Image}}'",
      },
      {
        label: "Compose 위치 확인",
        description: "Traefik compose 파일이 있는 작업 디렉터리를 찾습니다.",
        command: "docker inspect traefik --format '{{ index .Config.Labels \"com.docker.compose.project.working_dir\" }}'",
      },
      {
        label: "업데이트 적용",
        description: "새 이미지를 받은 뒤 안전 경로에서 Traefik만 재생성합니다.",
        command:
          'docker compose pull traefik && ' +
          '"${HOME}/docker/traefik-manager/scripts/run-traefik-recreate-safely.sh"',
      },
      {
        label: "업데이트 후 로그 확인",
        description: "시작 오류, ACME 오류, provider 오류가 없는지 확인합니다.",
        command: "docker compose logs -f --tail=100 traefik",
      },
    ],
    canApply: !digestPinned && (deployment?.can_apply ?? false),
    digestPinned,
    applyBlockedReason: deployment?.apply_blocked_reason || null,
    composeWorkingDir: deployment?.compose_working_dir || null,
    currentImage: deployment?.current_image || null,
    targetImage: deployment?.target_image || null,
    rollbackNote: digestPinned
      ? "전환 전에 현재 이미지 digest와 정상 Compose 체크포인트를 보존하세요."
      : dynamicCommands?.length
      ? "문제가 생기면 Compose 파일의 Traefik image 태그를 업데이트 전 값으로 되돌린 뒤 위의 `업데이트 적용` 명령을 다시 실행합니다."
      : "문제가 생기면 Compose 파일의 Traefik image 태그를 업데이트 전 값으로 되돌린 뒤 안전 재생성 스크립트를 다시 실행합니다.",
  };
}

function getUpdateRisk(currentVersion: string, latestVersion: string): TraefikUpdateRisk {
  const current = parseVersion(currentVersion);
  const latest = parseVersion(latestVersion);
  if (!current || !latest) return "unknown";
  if (latest.major > current.major) return "high";
  if (latest.minor > current.minor) return "medium";
  if (latest.patch > current.patch) return "low";
  return "unknown";
}

function parseVersion(version: string) {
  const match = version.match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function getRiskLabel(risk: TraefikUpdateRisk) {
  if (risk === "low") return "패치 업데이트";
  if (risk === "medium") return "마이너 업데이트";
  if (risk === "high") return "메이저 업데이트";
  return "영향도 확인 필요";
}

function getSummary(
  risk: TraefikUpdateRisk,
  currentVersion: string,
  latestVersion: string,
  securityUpdate: boolean,
  securityAdvisoryCount: number,
) {
  const securitySummary = securityUpdate
    ? `공식 보안 ${securityAdvisoryCount ? `권고 ${securityAdvisoryCount}건의 ` : ""}수정이 포함되어 우선 적용을 권장합니다. `
    : "";
  if (risk === "low") {
    return `${securitySummary}${currentVersion}에서 ${latestVersion}로 올라가는 패치 업데이트이며, 적용 후 라우터와 인증서 상태 확인이 필요합니다.`;
  }
  if (risk === "medium") {
    return `${securitySummary}${currentVersion}에서 ${latestVersion}로 올라가는 마이너 업데이트입니다. 릴리즈 노트 확인 후 짧은 점검 창에서 진행하는 것을 권장합니다.`;
  }
  if (risk === "high") {
    return `${securitySummary}${currentVersion}에서 ${latestVersion}로 올라가는 메이저 업데이트입니다. 설정 호환성 검토와 롤백 계획 없이 바로 적용하면 위험합니다.`;
  }
  return `${securitySummary}${currentVersion}에서 ${latestVersion}로 업데이트가 감지됐습니다. 버전 차이를 해석하지 못해 릴리즈 노트 확인이 필요합니다.`;
}
