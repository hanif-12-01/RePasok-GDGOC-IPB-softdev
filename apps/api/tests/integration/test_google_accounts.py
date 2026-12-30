"""Masuk dengan Google: daftar, menunggu persetujuan, disetujui jadi toko, lalu dicabut.

Verifikasi token Google diganti tiruan lewat dependency; tidak ada panggilan ke Google.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.api.v1.google import google_verifier
from app.config import get_settings
from app.main import create_app
from app.models.entities import AuditEvent, GoogleAccount

pytestmark = pytest.mark.integration

# credential tiruan -> isi token yang "sudah diverifikasi"
CLAIMS = {
    "budi": {"sub": "g-budi", "email": "Budi@gmail.com", "email_verified": True, "name": "Budi"},
    "kantor": {"sub": "g-kantor", "email": "sari@kantor.co.id", "email_verified": True},
    "belum": {"sub": "g-belum", "email": "belum@gmail.com", "email_verified": False},
}


def fake_verifier():
    def verify(credential: str, client_id: str):
        assert client_id == "client-uji"
        if credential not in CLAIMS:
            raise ApiError(401, "INVALID_GOOGLE_TOKEN", "Bukti masuk dari Google tidak sah.")
        return CLAIMS[credential]

    return verify


@pytest.fixture
def google(login, monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "client-uji")
    get_settings.cache_clear()

    def call(credential: str, intent: str, client: TestClient | None = None):
        if client is None:
            app = create_app()
            app.dependency_overrides[google_verifier] = fake_verifier
            client = TestClient(app)
        return client, client.post("/api/v1/auth/google", json={"credential": credential, "intent": intent})

    return call


def only_account(distributor) -> dict:
    items = distributor.get("/google-accounts").json()["items"]
    assert len(items) == 1
    return items[0]


def test_register_waits_then_admin_assigns_a_store(google, login, world):
    _, response = google("budi", "register")
    assert response.status_code == 200, response.text
    assert response.json() == {"status": "PENDING", "email": "budi@gmail.com", "session": None}
    assert "repasok_session" not in response.cookies

    # Masuk atau daftar lagi selama menunggu: tetap menunggu, tanpa baris ganda dan tanpa sesi.
    for intent in ("login", "register"):
        assert google("budi", intent)[1].json()["status"] == "PENDING"

    distributor = login("distributor")
    account = only_account(distributor)
    assert (account["status"], account["email"], account["store_id"]) == ("PENDING", "budi@gmail.com", None)

    path = f"/google-accounts/{account['id']}/approve"
    approved = distributor.post(path, {"store_id": "store-b"}, key="setuju-1")
    assert approved.status_code == 200, approved.text
    assert (approved.json()["status"], approved.json()["store_id"]) == ("APPROVED", "store-b")
    assert distributor.post(path, {"store_id": "store-b"}, key="setuju-1").json() == approved.json()
    assert distributor.post(path, {"store_id": "store-c"}).status_code == 409

    client, signed_in = google("budi", "login")
    body = signed_in.json()
    assert body["status"] == "SIGNED_IN"
    assert (body["session"]["role"], body["session"]["store_id"]) == ("STORE", "store-b")
    assert client.get("/api/v1/auth/me").json() == body["session"]
    # Akun toko tidak boleh melihat atau memutuskan pendaftar.
    assert client.get("/api/v1/google-accounts").status_code == 403

    with Session(world) as db:
        assert db.scalar(select(func.count()).select_from(AuditEvent).where(
            AuditEvent.action == "google_account.approve")) == 1


def test_revoke_ends_the_session_and_blocks_login(google, login):
    google("budi", "register")
    distributor = login("distributor")
    account_id = only_account(distributor)["id"]
    distributor.post(f"/google-accounts/{account_id}/approve", {"store_id": "store-a"})
    client, _ = google("budi", "login")
    assert client.get("/api/v1/auth/me").status_code == 200

    assert distributor.post(f"/google-accounts/{account_id}/reject").status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401
    assert distributor.get("/google-accounts").json()["items"] == []
    _, again = google("budi", "login")
    assert (again.status_code, again.json()["code"]) == (403, "ACCOUNT_REJECTED")
    # Boleh mengajukan lagi, dan kembali menunggu.
    assert google("budi", "register")[1].json()["status"] == "PENDING"
    assert only_account(distributor)["status"] == "PENDING"


def test_only_registered_gmail_accounts_get_in(google, world):
    _, unknown = google("budi", "login")
    assert (unknown.status_code, unknown.json()["code"]) == (404, "ACCOUNT_NOT_REGISTERED")
    for credential in ("kantor", "belum"):
        _, response = google(credential, "register")
        assert (response.status_code, response.json()["code"]) == (403, "GMAIL_REQUIRED")
    _, fake = google("palsu", "register")
    assert (fake.status_code, fake.json()["code"]) == (401, "INVALID_GOOGLE_TOKEN")
    with Session(world) as db:
        assert db.scalar(select(func.count()).select_from(GoogleAccount)) == 0


def test_other_distributor_cannot_see_or_decide(google, login):
    google("budi", "register")
    account_id = only_account(login("distributor"))["id"]
    other = login("distributor_lain")
    assert other.get("/google-accounts").json()["items"] == []
    assert other.post(f"/google-accounts/{account_id}/approve", {"store_id": "store-a"}).status_code == 404
    assert other.post(f"/google-accounts/{account_id}/reject").status_code == 404


def test_google_login_is_off_without_client_id(login, monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    get_settings.cache_clear()
    client = TestClient(create_app())
    assert client.get("/api/v1/auth/google").json() == {"enabled": False, "client_id": None}
    response = client.post("/api/v1/auth/google", json={"credential": "x", "intent": "login"})
    assert (response.status_code, response.json()["code"]) == (503, "GOOGLE_DISABLED")
