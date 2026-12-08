"""Test setup: the Django settings and a fake render sidecar.

The fake sidecar is a real HTTP server (http.server) in a thread on 127.0.0.1, on a port that
the system gives. Each test sets its answer.
"""

from __future__ import annotations

import json
import socket
import threading
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest

TESTS = Path(__file__).resolve().parent


def pytest_configure(config: pytest.Config) -> None:
    from django.conf import settings

    settings.configure(
        DEBUG=False,
        SECRET_KEY="veneer-django-tests",
        ALLOWED_HOSTS=["testserver"],
        INSTALLED_APPS=["veneer_django"],
        TEMPLATES=[
            {
                "BACKEND": "django.template.backends.django.DjangoTemplates",
                "DIRS": [TESTS / "templates"],
                "APP_DIRS": True,
            }
        ],
        USE_TZ=True,
    )


@dataclass
class Received:
    """One request that the fake sidecar got."""

    method: str
    path: str
    headers: dict[str, str]
    body: bytes

    def json(self) -> Any:
        return json.loads(self.body)


@dataclass
class FakeSidecar:
    """A fake render sidecar. Set `reply` (status, content type, body) before the request."""

    port: int = 0
    reply: tuple[int, str, bytes] = (200, "text/plain; charset=utf-8", b"ok")
    hold: bool = False
    #: Bytes to add to the content-length, so the answer stops before its end.
    missing_bytes: int = 0
    requests: list[Received] = field(default_factory=list)
    release: threading.Event = field(default_factory=threading.Event)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def answer_json(self, status: int, value: Any) -> None:
        self.reply = (status, "application/json; charset=utf-8", json.dumps(value).encode())

    def answer_result(self, **fields: Any) -> dict[str, Any]:
        """Answers 200 with a render result. `fields` replace the default fields."""
        result = {
            "status": 200,
            "head": "<title>Post 1</title>",
            "body": "<main><h1>Post 1</h1></main>",
            "headers": {},
            "state": {"url": "/posts/1", "props": {"post": {"id": 1, "title": "Post 1"}}},
        }
        result.update(fields)
        self.answer_json(200, result)
        return result


class Handler(BaseHTTPRequestHandler):
    server: _Server

    def do_GET(self) -> None:
        self._handle()

    def do_POST(self) -> None:
        self._handle()

    def _handle(self) -> None:
        fake = self.server.fake
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length)
        headers = {name.lower(): value for name, value in self.headers.items()}
        fake.requests.append(Received(self.command, self.path, headers, body))
        if fake.hold:
            fake.release.wait(10)
        status, content_type, payload = fake.reply
        try:
            self.send_response(status)
            self.send_header("content-type", content_type)
            self.send_header("content-length", str(len(payload) + fake.missing_bytes))
            self.end_headers()
            self.wfile.write(payload)
        except OSError:
            # The client closed the connection, for example after its timeout.
            pass

    def log_message(self, format: str, *args: Any) -> None:
        pass


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    fake: FakeSidecar


@pytest.fixture
def sidecar() -> Any:
    fake = FakeSidecar()
    server = _Server(("127.0.0.1", 0), Handler)
    server.fake = fake
    fake.port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
    thread.start()
    yield fake
    fake.release.set()
    server.shutdown()
    server.server_close()
    thread.join(5)


@pytest.fixture
def refused_url() -> Any:
    """The URL of a port that refuses each connection: a free port with no socket on it.

    A socket that is bound but does not listen is not correct: macOS does not refuse a
    connection to it, so the client waits until its timeout.
    """
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    yield f"http://127.0.0.1:{port}"


@pytest.fixture
def csrf_token(monkeypatch: pytest.MonkeyPatch) -> str:
    """A fixed CSRF token in the state of each page: the token of the case of page-html.json
    with a CSRF token. Each call of `get_token()` of Django gives a new masked token.
    """
    token = "k9+/Zx=="
    monkeypatch.setattr("veneer_django.shortcuts.get_token", lambda request: token)
    return token
