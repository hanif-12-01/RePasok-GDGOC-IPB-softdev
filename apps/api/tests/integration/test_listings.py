"""`GET /slots`, `GET /stores`, dan `GET /orders/risks` hanya memuat lingkup distributor pemanggil."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.integration


def test_slots_list_with_order_ids(login):
    owner, other = login("distributor"), login("distributor_lain")
    created = owner.post(
        "/slots",
        {
            "route_id": "RUTE-KUPANG",
            "service": "REGULER",
            "eta_date": "2099-01-05",
            "cutoff_at": "2099-01-04T10:00:00+08:00",
            "cost_idr": 150000,
        },
    ).json()

    items = owner.get("/slots").json()["items"]
    assert {item["id"]: item["order_id"] for item in items} == {
        "slot-a-demo": "PO-A",
        "slot-b-demo": "PO-B",
        "slot-c-demo": "PO-C",
        "slot-d-demo": "PO-D",
        "slot-e-demo": "PO-E",
        "slot-f-demo": "PO-F",
        "slot-g-demo": "PO-G",
        created["id"]: None,
    }
    assert items[-1] == {**created, "order_id": None}
    assert other.get("/slots").json() == {"items": []}
    assert login("toko_a").get("/slots").status_code == 403


def test_stores_list(login):
    owner, other = login("distributor"), login("distributor_lain")
    assert owner.get("/stores").json() == {
        "items": [{"store_id": f"store-{key}"} for key in "abcdefg"]
    }
    assert other.get("/stores").json() == {"items": []}
    assert login("toko_a").get("/stores").status_code == 403


def test_order_risks_show_flags_only(login):
    owner, other = login("distributor"), login("distributor_lain")
    body = owner.get("/orders/risks").json()
    assert {item["order_id"]: item["risk"] for item in body["items"]} == {
        "PO-A": "AT_RISK",
        "PO-B": "SAFE",
        "PO-C": "SAFE",
        "PO-D": "SAFE",
        "PO-E": "SAFE",
        "PO-F": "AT_RISK_IF_LATE",
        "PO-G": "AT_RISK",
    }
    # Perkiraan tanggal habis boleh dilihat distributor; jumlah stok tidak.
    assert all(
        set(i)
        == {"order_id", "store_id", "risk", "blocker", "runs_out_on", "short_days", "overfull_from", "safe_partner_count"}
        for i in body["items"]
    )
    assert {i["order_id"] for i in body["items"] if i["runs_out_on"]} == {"PO-A", "PO-F", "PO-G"}
    full = {i["order_id"] for i in body["items"] if i["overfull_from"]}
    assert full == {"PO-B", "PO-C", "PO-D", "PO-E"}
    assert other.get("/orders/risks").json()["items"] == []
    assert login("toko_a").get("/orders/risks").status_code == 403
