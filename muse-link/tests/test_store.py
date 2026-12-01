from muse_link.store import Store


def test_idempotency_key_returns_the_first_receipt(tmp_path):
    store = Store(tmp_path / "db.sqlite")
    first = store.accept("hello", "evt_1")
    again = store.accept("hello again", "evt_1")
    assert again.id == first.id and again.duplicate
    assert store.accept("other", None).id != first.id


def test_send_in_flight_at_restart_becomes_unknown(tmp_path):
    path = tmp_path / "db.sqlite"
    store = Store(path)
    receipt = store.accept("hello", "evt_1")
    assert store.claim_next().id == receipt.id
    assert Store(path).get(receipt.id).status == "unknown"


def test_claims_in_order_and_old_receipts_expire(tmp_path):
    store = Store(tmp_path / "db.sqlite")
    old = store.accept("old", "evt_old", now=0)
    new = store.accept("new", "evt_new")
    assert store.get(old.id) is None
    assert store.claim_next().id == new.id
    assert store.claim_next() is None
