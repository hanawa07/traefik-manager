import re
import subprocess
from urllib.parse import SplitResult, urlsplit

HOSTNAME = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
CURL_FAILURE = {6: "DNS", 7: "TCP", 28: "시간 초과", 35: "TLS", 60: "TLS 인증서"}


def parse_https_routes(value: str) -> tuple[SplitResult, ...]:
    urls = value.splitlines()
    if not 1 <= len(urls) <= 3 or len(set(urls)) != len(urls):
        raise ValueError("서로 다른 HTTPS 점검 주소 1~3개를 한 줄에 하나씩 지정하세요")
    routes = []
    for index, url in enumerate(urls, start=1):
        try:
            route = urlsplit(url)
            if (
                not 1 <= len(url) <= 2048
                or not all(33 <= ord(char) <= 126 for char in url)
                or route.scheme != "https"
                or route.netloc != route.hostname
                or not HOSTNAME.fullmatch(route.hostname or "")
                or "?" in url or "#" in url
            ):
                raise ValueError
        except ValueError:
            raise ValueError(f"HTTPS 점검 주소 {index}번은 자격 증명 없는 공개 HTTPS 주소여야 합니다") from None
        routes.append(route)
    return tuple(routes)


def validate_https_routes(curl_bin: str, routes: tuple[SplitResult, ...]) -> None:
    for index, route in enumerate(routes, start=1):
        origin = ["--resolve", f"{route.hostname}:443:127.0.0.1"]
        for label, extra in (("Traefik 직접", origin), ("공개 DNS", [])):
            problem = _https_problem(curl_bin, route.geturl(), extra)
            if problem:
                raise ValueError(f"HTTPS 점검 {index}번 ({label}) 실패: {problem}")


def _https_problem(curl_bin: str, url: str, extra: list[str]) -> str | None:
    try:
        result = subprocess.run(
            [curl_bin, "-q", "--noproxy", "*", "--proto", "=https", "--globoff", "--silent",
             "--max-time", "4", "--retry", "1", "--retry-delay", "1",
             "--retry-max-time", "5", "--output", "/dev/null", "--write-out", "%{http_code}",
             *extra, "--", url],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=10,
        )
    except subprocess.TimeoutExpired:
        return "시간 초과"
    except OSError:
        return "curl 실행 실패"
    if result.returncode:
        return CURL_FAILURE.get(result.returncode, "연결 오류")
    code = result.stdout.strip()
    if code == "200":
        return None
    return f"HTTP {code}" if re.fullmatch(r"[1-5][0-9]{2}", code) else "HTTP 응답 확인 실패"
