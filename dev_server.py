"""Serve the frontend locally and proxy API requests to the deployed backend."""

from __future__ import annotations

import argparse
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
UPSTREAM_API = "https://phishguard-api-ti0v.onrender.com"
MAX_REQUEST_BYTES = 5 * 1024 * 1024
RESPONSE_HEADERS = {"Content-Type", "Cache-Control", "X-Request-ID"}


class PhishGuardDevHandler(SimpleHTTPRequestHandler):
    def _is_api_request(self) -> bool:
        return self.path == "/api" or self.path.startswith("/api/")

    def _send_json_error(self, status: int, message: str) -> None:
        body = json.dumps({"detail": message}, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _proxy_api_request(self) -> None:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json_error(400, "Invalid Content-Length header")
            return

        if content_length > MAX_REQUEST_BYTES:
            self._send_json_error(413, "Local proxy request is too large")
            return

        body = self.rfile.read(content_length) if content_length else None
        headers = {"Accept": "application/json"}
        if content_type := self.headers.get("Content-Type"):
            headers["Content-Type"] = content_type

        request = Request(
            f"{UPSTREAM_API}{self.path}",
            data=body,
            headers=headers,
            method=self.command,
        )

        try:
            with urlopen(request, timeout=120) as response:
                response_body = response.read()
                self.send_response(response.status)
                for name, value in response.headers.items():
                    if name in RESPONSE_HEADERS:
                        self.send_header(name, value)
                self.send_header("Content-Length", str(len(response_body)))
                self.end_headers()
                self.wfile.write(response_body)
        except HTTPError as error:
            response_body = error.read()
            self.send_response(error.code)
            self.send_header("Content-Type", error.headers.get("Content-Type", "application/json"))
            self.send_header("Content-Length", str(len(response_body)))
            self.end_headers()
            self.wfile.write(response_body)
        except (TimeoutError, URLError) as error:
            reason = getattr(error, "reason", str(error))
            self._send_json_error(502, f"Unable to reach the deployed API: {reason}")

    def do_GET(self) -> None:
        if self._is_api_request():
            self._proxy_api_request()
            return
        super().do_GET()

    def do_POST(self) -> None:
        if not self._is_api_request():
            self._send_json_error(404, "Not found")
            return
        self._proxy_api_request()

    def do_OPTIONS(self) -> None:
        if not self._is_api_request():
            self._send_json_error(404, "Not found")
            return
        self.send_response(204)
        self.send_header("Allow", "GET, POST, OPTIONS")
        self.end_headers()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()

    handler = partial(PhishGuardDevHandler, directory=str(ROOT))
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"PhishGuard local preview: http://127.0.0.1:{args.port}/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
