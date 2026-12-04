import json
import re
from dataclasses import dataclass
from uuid import uuid4

from traefik_update_models import RunnerConfig, version_from_image
from traefik_update_preflight import (
    OFFICIAL_TRAEFIK_REPOSITORIES,
    _create_backup,
    _find_image_compose_file,
    _replace_compose_image,
)
from traefik_update_runtime import _compose_command, _docker_inspect, _run

LOCAL_IMAGE_ONLY = ("--no-deps", "--no-build", "--pull", "never")


@dataclass(frozen=True)
class ManualImage:
    previous: str
    previous_id: str
    target: str
    target_id: str
    version: str

    @classmethod
    def prepare(cls, config: RunnerConfig, target: str, current_version: str) -> "ManualImage":
        version = _official_pinned_version(target)
        previous = _docker_inspect(config, "{{.Config.Image}}")
        if _official_pinned_version(previous) != current_version:
            raise ValueError("기존 고정 태그와 실행 버전이 다릅니다")
        current = tuple(map(int, current_version[1:].split(".")))
        candidate = tuple(map(int, version[1:].split(".")))
        if candidate[0] != current[0] or candidate <= current:
            raise ValueError("수동 이미지 전환은 동일 메이저의 상향 버전만 허용합니다")
        previous_id = _local_image_id(config, previous)
        if previous_id != _docker_inspect(config, "{{.Image}}"):
            raise ValueError("기존 복구 이미지가 실행 중인 이미지와 일치하지 않습니다")
        target_id = _local_image_id(config, target)
        if previous_id == target_id:
            raise ValueError("후보 이미지가 기존 이미지와 같습니다")
        return cls(previous, previous_id, target, target_id, version)

    def backup_and_check(self, config: RunnerConfig) -> dict:
        compose = _compose_model(config)
        service = compose["services"][config.service]
        if service.get("image") != self.previous:
            raise ValueError("Compose의 Traefik 이미지가 기존 고정 이미지와 다릅니다")
        if (
            not config.acme_file.is_relative_to(config.compose_dir)
            or not config.acme_file.is_file()
            or not config.acme_file.stat().st_size
        ):
            raise ValueError("백업할 ACME 저장소를 확인할 수 없습니다")
        _create_backup(config, uuid4().hex)
        return compose

    def apply(self, config: RunnerConfig, current_compose: dict) -> None:
        path = _find_image_compose_file(config.compose_files, self.previous)
        _replace_compose_image(path, self.previous, self.target)
        current_compose["services"][config.service]["image"] = self.target
        if _compose_model(config) != current_compose:
            raise ValueError("Compose에서 승인된 이미지 외의 변경을 감지했습니다")

    def validate(self, config: RunnerConfig, *, rollback: bool = False) -> None:
        image, image_id = (self.previous, self.previous_id) if rollback else (self.target, self.target_id)
        if (
            _docker_inspect(config, "{{.Config.Image}}") != image
            or _docker_inspect(config, "{{.Image}}") != image_id
        ):
            raise ValueError("실행 중인 이미지가 검증된 digest 고정 이미지와 다릅니다")


def _official_pinned_version(image: str) -> str:
    tagged, separator, _ = image.partition("@")
    if not separator or tagged.rpartition(":")[0] not in OFFICIAL_TRAEFIK_REPOSITORIES:
        raise ValueError("공식 Traefik 이미지의 버전 태그와 sha256 digest가 모두 필요합니다")
    return version_from_image(image)


def _local_image_id(config: RunnerConfig, image: str) -> str:
    try:
        image_id = _run([config.docker_bin, "image", "inspect", "--format", "{{.Id}}", image])
    except RuntimeError as exc:
        raise ValueError("후보 및 복구 digest 이미지가 모두 로컬에 준비되어야 합니다") from exc
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
        raise ValueError("로컬 이미지 ID를 확인할 수 없습니다")
    return image_id


def _compose_model(config: RunnerConfig) -> dict:
    try:
        return json.loads(_run([*_compose_command(config), "config", "--format", "json"]))
    except (RuntimeError, ValueError) as exc:
        raise ValueError("Traefik Compose 설정을 검증할 수 없습니다") from exc
