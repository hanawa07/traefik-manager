import subprocess
import unittest
from unittest.mock import patch

from traefik_manual_https import parse_https_routes, validate_https_routes


class ManualHttpsTests(unittest.TestCase):
    def test_invalid_url_rejected_without_exposing_input(self) -> None:
        for raw in (
            "http://example.com/", "https://user:secret@example.com/",
            "https://example.com/?token=secret", "https://example.com/#secret",
            "https://example.com:8443/", "https://127.0.0.1/",
        ):
            with self.subTest(raw=raw):
                with self.assertRaisesRegex(ValueError, "주소 1번") as failure:
                    parse_https_routes(raw)
                self.assertNotIn(raw, str(failure.exception))

    def test_valid_tls_is_required_even_if_curl_wrote_200(self) -> None:
        routes = parse_https_routes("https://example.com/")
        invalid_cert = subprocess.CompletedProcess([], 60, "200")
        with patch("traefik_manual_https.subprocess.run", return_value=invalid_cert) as run:
            with self.assertRaisesRegex(ValueError, "Traefik 직접.*TLS 인증서"):
                validate_https_routes("curl", routes)
        run.assert_called_once()
        self.assertIn("example.com:443:127.0.0.1", run.call_args.args[0])
