"""Pixie JSON API tests (LLM stubbed). Run: cd edubot && pytest tests/test_pixie_api.py -v"""
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str((ROOT / "../EduBot_Dataset_v1.2/scripts").resolve()))

jwt = pytest.importorskip("jwt")
pytest.importorskip("fastapi")
SECRET = "unit-test-secret-unit-test-secret-1234567890"


def tok(sub="201003491", role="Student"):
    return jwt.encode({"sub": sub, "role": role, "iss": "CourseManagementApi", "aud": "CourseManagementApiClients",
                       "exp": int(time.time()) + 600}, SECRET, algorithm="HS256")


@pytest.fixture(scope="module")
def client():
    import os
    os.environ.update(JWT_SECRET=SECRET)
    from fastapi.testclient import TestClient
    import app as appmod
    import bot
    bot.EduBot.chat = lambda self, m: f"echo:{self.session_sid}:{m}"
    return TestClient(appmod.build_server())


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_root_is_api_only_no_gradio(client):
    r = client.get("/")
    assert r.status_code == 200
    assert r.json() == {"service": "pixie-api", "status": "ok"}


def test_chat_uses_token_identity(client):
    r = client.post("/api/chat", json={"message": "what is my gpa"}, headers={"Authorization": f"Bearer {tok()}"})
    assert r.status_code == 200
    assert r.json()["reply"] == "echo:201003491:what is my gpa"


@pytest.mark.parametrize("hdr,code", [({}, 401), ({"Authorization": "Bearer junk"}, 401)])
def test_chat_requires_valid_token(client, hdr, code):
    assert client.post("/api/chat", json={"message": "hi"}, headers=hdr).status_code == code


def test_non_student_forbidden(client):
    r = client.post("/api/chat", json={"message": "hi"}, headers={"Authorization": f"Bearer {tok('EMP190101', 'Advisor')}"})
    assert r.status_code == 403


def test_unknown_student(client):
    r = client.post("/api/chat", json={"message": "hi"}, headers={"Authorization": f"Bearer {tok('000000001')}"})
    assert r.status_code == 404


def test_cors_allows_portal(client):
    r = client.options("/api/chat", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
