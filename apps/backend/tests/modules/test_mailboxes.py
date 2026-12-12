"""Gmail connectors in the admin API: Google sign-in, options, pause, disconnect (FEAT-004).

Every test runs against the fake Google of google_fake.py; nothing reaches Google.
"""

import hashlib
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis import Redis
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import create_app
from app.models import AuditEvent, Organization, User
from app.modules.mailboxes import router as mailbox_router
from app.modules.mailboxes.gmail import AUTHORIZE_URL, SCOPES, code_challenge
from app.modules.mailboxes.models import Mailbox
from tests.conftest import PASSWORD_HASH, REDIS, Account, MakeMember, new_browser, settings, sign_in
from tests.modules.google_fake import (
    REDIRECT_URI,
    SENTINEL,
    FakeGoogle,
    mail_settings,
    make_google,
    make_mailbox,
    token_box,
)

API = "/api/v1/admin"
CALLBACK = f"{API}/mailboxes/callback"
UNKNOWN = "/admin/organizations?mailbox=error&code=state"


@pytest.fixture
def google() -> FakeGoogle:
    return FakeGoogle()


@pytest.fixture
def app(database_url: str, db: Session, tmp_path: Path, google: FakeGoogle) -> FastAPI:
    """The app with email import configured, talking to the fake Google."""
    app = create_app(mail_settings(settings(database_url, REDIS, tmp_path)))
    app.state.google = make_google(google)
    return app


@pytest.fixture
def redis() -> Iterator[Redis]:
    client = Redis.from_url(REDIS)
    yield client
    client.close()


@pytest.fixture
def organization(make_member: MakeMember) -> UUID:
    organization_id = make_member().organization_id
    assert organization_id
    return organization_id


@pytest.fixture
def as_admin(client: TestClient, admin: Account) -> TestClient:
    sign_in(client, "admin", admin)
    return client


def state_key(state: str) -> str:
    return f"mailbox-oauth:{hashlib.sha256(state.encode()).hexdigest()}"


def start(client: TestClient, organization_id: UUID) -> tuple[str, str]:
    """(url, state) of a sign-in started for the organization."""
    response = client.post(f"{API}/organizations/{organization_id}/mailboxes/connect")
    assert response.status_code == 200, response.text
    url = response.json()["url"]
    return url, parse_qs(urlsplit(url).query)["state"][0]


def connect(
    client: TestClient, google: FakeGoogle, organization_id: UUID, email: str | None = None
) -> str:
    """Signs in at the fake Google and finishes; returns the redirect."""
    url, state = start(client, organization_id)
    code = google.authorize(url, email)
    response = client.post(CALLBACK, json={"state": state, "code": code})
    assert response.status_code == 200, response.text
    return response.json()["redirect"]


def client_session(browser: TestClient, member: Account) -> TestClient:
    """Signs a client user in and sends their session to every path, as a tool could."""
    sign_in(browser, "client", member)
    browser.headers["Cookie"] = f"paperpilot_client={browser.cookies['paperpilot_client']}"
    return browser


def back(organization_id: UUID, outcome: str) -> str:
    return f"/admin/organizations/{organization_id}?tab=mailboxes&mailbox={outcome}"


def mailboxes(db: Session) -> list[Mailbox]:
    db.expire_all()
    return list(db.scalars(select(Mailbox).order_by(Mailbox.id)))


def audits(db: Session, prefix: str = "mailbox.") -> list[AuditEvent]:
    db.expire_all()
    events = db.scalars(select(AuditEvent).order_by(AuditEvent.id))
    return [event for event in events if event.action.startswith(prefix)]


def listed(client: TestClient, organization_id: UUID) -> dict:
    response = client.get(f"{API}/organizations/{organization_id}/mailboxes")
    assert response.status_code == 200, response.text
    return response.json()


def suspend(db: Session, organization_id: UUID) -> None:
    db.execute(
        update(Organization).where(Organization.id == organization_id).values(status="suspended")
    )
    db.commit()


# Connecting


def test_connect_asks_google_for_read_only_mail_with_a_single_use_state(
    as_admin: TestClient, admin: Account, organization: UUID, redis: Redis
) -> None:
    url, state = start(as_admin, organization)

    parts = urlsplit(url)
    query = {key: values[0] for key, values in parse_qs(parts.query).items()}
    assert f"{parts.scheme}://{parts.netloc}{parts.path}" == AUTHORIZE_URL
    assert query["scope"] == SCOPES and "gmail.readonly" in query["scope"]
    assert (query["access_type"], query["prompt"], query["response_type"]) == (
        "offline",
        "consent",
        "code",
    )
    assert query["redirect_uri"] == REDIRECT_URI
    assert query["code_challenge_method"] == "S256"
    assert len(state) >= 43
    # Kept for 10 minutes under its hash, bound to this admin and organization.
    assert redis.get(f"mailbox-oauth:{state}") is None
    flow = json.loads(redis.get(state_key(state)) or "{}")
    assert (flow["admin_id"], flow["organization_id"]) == (str(admin.user_id), str(organization))
    assert code_challenge(flow["verifier"]) == query["code_challenge"]
    assert 590 <= redis.ttl(state_key(state)) <= 600
    # Every sign-in gets its own state.
    assert start(as_admin, organization)[1] != state


def test_a_sign_in_connects_the_mailbox(
    as_admin: TestClient, admin: Account, organization: UUID, google: FakeGoogle, db: Session
) -> None:
    google.email = "Invoices@GoogleMail.com"

    assert connect(as_admin, google, organization) == back(organization, "connected")

    [mailbox] = mailboxes(db)
    assert (mailbox.organization_id, mailbox.email, mailbox.status) == (
        organization,
        "invoices@gmail.com",
        "active",
    )
    assert mailbox.connected_by == admin.user_id
    # Encrypted for this connector: the fake's refresh token opens with its ID only.
    token, _ = token_box().open(mailbox.token_ciphertext, mailbox.key_version, mailbox.id)
    assert token.startswith("1//refresh-")
    # The whole window back, from midnight UTC.
    since = datetime.combine(datetime.now(UTC).date() - timedelta(days=30), time(), UTC)
    assert mailbox.since == since
    [item] = listed(as_admin, organization)["items"]
    assert item["email"] == "invoices@gmail.com"
    assert item["connected_by"] == "Alex Example"
    assert item["imported_count"] == item["skipped_count"] == item["failed_checks"] == 0
    [event] = audits(db)
    assert (event.action, event.actor_id, event.target_id) == (
        "mailbox.connected",
        admin.user_id,
        mailbox.id,
    )
    assert event.details == {
        "mailbox_id": str(mailbox.id),
        "email": "invoices@gmail.com",
        "reconnected": False,
    }


def test_an_organization_may_have_several_mailboxes(
    as_admin: TestClient, organization: UUID, google: FakeGoogle
) -> None:
    connect(as_admin, google, organization, "a@gmail.com")
    connect(as_admin, google, organization, "a.b+x@gmail.com")

    items = listed(as_admin, organization)["items"]
    # Newest first; dots and + tags are kept.
    assert [item["email"] for item in items] == ["a.b+x@gmail.com", "a@gmail.com"]


def test_connecting_again_keeps_the_connector_and_its_history(
    as_admin: TestClient, admin: Account, organization: UUID, google: FakeGoogle, db: Session
) -> None:
    connect(as_admin, google, organization, "box@gmail.com")
    [mailbox] = mailboxes(db)
    mailbox.mark_needs_reconnect()
    mailbox.imported_count, mailbox.skipped_count, mailbox.failed_checks = 7, 2, 3
    mailbox.filter = "from:billing@kaveri.test"
    # A check still running with the old token holds the lease.
    mailbox.checking_until = datetime.now(UTC) + timedelta(minutes=5)
    db.commit()

    assert connect(as_admin, google, organization, "BOX@googlemail.com") == back(
        organization, "connected"
    )

    [again] = mailboxes(db)
    assert again.id == mailbox.id
    assert (again.status, again.last_error, again.failed_checks) == ("active", None, 0)
    assert (again.imported_count, again.skipped_count) == (7, 2)
    assert again.filter == "from:billing@kaveri.test"
    assert again.token_ciphertext is not None
    # That check can no longer mark the new connection as needing sign-in again.
    assert again.checking_until is None
    assert [event.details["reconnected"] for event in audits(db)] == [False, True]


def test_another_organization_cannot_take_a_connected_address(
    as_admin: TestClient,
    make_member: MakeMember,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
) -> None:
    other = make_member().organization_id
    assert other
    connect(as_admin, google, organization, "shared@gmail.com")
    revoked = len(google.revoked)

    assert connect(as_admin, google, other, "shared@gmail.com") == back(
        other, "error&code=conflict"
    )

    [mailbox] = mailboxes(db)
    assert mailbox.organization_id == organization
    # Not revoked: Google would end the account's whole grant, the working connector's too.
    assert len(google.revoked) == revoked
    assert [event.details["reconnected"] for event in audits(db)] == [False]


def test_a_disconnected_mailbox_frees_its_address(
    as_admin: TestClient,
    admin: Account,
    make_member: MakeMember,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
) -> None:
    other = make_member().organization_id
    assert other
    make_mailbox(db, organization, admin.user_id, email="moved@gmail.com", status="disconnected")

    assert connect(as_admin, google, other, "moved@gmail.com") == back(other, "connected")

    assert sorted((m.organization_id == other, m.status) for m in mailboxes(db)) == [
        (False, "disconnected"),
        (True, "active"),
    ]


def test_the_database_keeps_one_live_connector_per_address(
    as_admin: TestClient,
    admin: Account,
    make_member: MakeMember,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two sign-ins for one address at the same moment: the unique index decides."""
    other = make_member().organization_id
    assert other
    url, state = start(as_admin, other)
    code = google.authorize(url, "race@gmail.com")
    original = google._on_profile

    def profile_then_lose_the_race(*args: object) -> tuple[int, dict]:
        make_mailbox(db, organization, admin.user_id, email="race@gmail.com", google=google)
        return original(*args)  # type: ignore[arg-type]

    monkeypatch.setattr(google, "_on_profile", profile_then_lose_the_race)
    redirect = as_admin.post(CALLBACK, json={"state": state, "code": code}).json()["redirect"]

    assert redirect == back(other, "error&code=conflict")
    assert [m.organization_id for m in mailboxes(db)] == [organization]
    assert audits(db) == []


# Every way a sign-in ends without a connector


def test_a_used_state_works_once(
    as_admin: TestClient, organization: UUID, google: FakeGoogle, db: Session
) -> None:
    url, state = start(as_admin, organization)
    code = google.authorize(url)
    first = as_admin.post(CALLBACK, json={"state": state, "code": code}).json()

    again = as_admin.post(CALLBACK, json={"state": state, "code": code}).json()

    assert first["redirect"] == back(organization, "connected")
    assert again["redirect"] == UNKNOWN
    assert len(mailboxes(db)) == 1


FAILURES = {
    "denied": lambda google, organization, db: {"error": "access_denied"},
    "scope": lambda google, organization, db: setattr(google, "scope", "openid email"),
    "no_refresh": lambda google, organization, db: setattr(google, "give_refresh_token", False),
    "suspended": lambda google, organization, db: suspend(db, organization),
    "google": lambda google, organization, db: google.fail("token", 500),
    "google-profile": lambda google, organization, db: google.fail("profile", 503),
    "google-network": lambda google, organization, db: google.fail("token", "network"),
    "google-refused": lambda google, organization, db: google.fail("token", "invalid_grant"),
}


@pytest.mark.parametrize("case", FAILURES)
def test_each_failure_ends_with_its_code_and_stores_nothing(
    as_admin: TestClient,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    redis: Redis,
    case: str,
) -> None:
    url, state = start(as_admin, organization)
    code = google.authorize(url)
    body = {"state": state, "code": code, **(FAILURES[case](google, organization, db) or {})}

    response = as_admin.post(CALLBACK, json=body)

    assert response.status_code == 200
    expected = case.split("-")[0]
    assert response.json() == {"redirect": back(organization, f"error&code={expected}")}
    assert mailboxes(db) == []
    assert audits(db) == []
    assert redis.get(state_key(state)) is None  # consumed all the same
    if case in ("scope", "no_refresh", "google-profile"):
        assert len(google.revoked) == 1  # what Google gave is handed back


@pytest.mark.parametrize("case", ["unknown", "expired", "foreign", "empty"])
def test_a_state_that_is_not_this_admins_is_refused(
    client: TestClient,
    admin: Account,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    redis: Redis,
    case: str,
) -> None:
    other_admin = Account(*_other_admin(db))
    sign_in(client, "admin", admin)
    url, state = start(client, organization)
    code = google.authorize(url)
    if case == "unknown":
        state = "x" * 43
    elif case == "expired":
        redis.delete(state_key(state))
    elif case == "empty":
        state = ""
    else:
        client = new_browser(client)
        sign_in(client, "admin", other_admin)

    response = client.post(CALLBACK, json={"state": state, "code": code})

    assert response.json() == {"redirect": UNKNOWN}
    assert mailboxes(db) == []
    assert audits(db) == []
    assert google.calls["token"] == 0
    if case == "foreign":
        # Consumed: the admin who started it must start again.
        assert redis.get(state_key(state)) is None


def _other_admin(db: Session) -> tuple[UUID, str, None]:
    user = User(
        email=f"{uuid4().hex}@example.com",
        full_name="Other Admin",
        password_hash=PASSWORD_HASH,
        role="super_admin",
    )
    db.add(user)
    db.commit()
    return user.id, user.email, None


def test_without_an_admin_session_the_callback_consumes_nothing(
    client: TestClient,
    admin: Account,
    make_member: MakeMember,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    redis: Redis,
) -> None:
    sign_in(client, "admin", admin)
    url, state = start(client, organization)
    code = google.authorize(url)
    visitor = new_browser(client)
    member = client_session(new_browser(client), make_member(organization))

    assert visitor.post(CALLBACK, json={"state": state, "code": code}).status_code == 401
    assert member.post(CALLBACK, json={"state": state, "code": code}).status_code == 403
    assert redis.get(state_key(state)) is not None
    assert google.calls["token"] == 0
    # The admin's own browser still finishes.
    assert client.post(CALLBACK, json={"state": state, "code": code}).json() == {
        "redirect": back(organization, "connected")
    }
    assert len(mailboxes(db)) == 1


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"state": 5},
        {"state": "s" * 2049},
        {"state": "s", "code": "c" * 2049},
        {"state": "s", "error": "e" * 2049},
    ],
)
def test_a_malformed_callback_is_refused(
    as_admin: TestClient, body: dict, google: FakeGoogle
) -> None:
    response = as_admin.post(CALLBACK, json=body)

    assert response.status_code == 422
    assert "s" * 2049 not in response.text and "c" * 2049 not in response.text
    assert google.calls["token"] == 0


def test_a_suspended_organization_cannot_start_a_sign_in(
    as_admin: TestClient, organization: UUID, db: Session
) -> None:
    suspend(db, organization)

    response = as_admin.post(f"{API}/organizations/{organization}/mailboxes/connect")

    assert (response.status_code, response.json()["detail"]) == (
        409,
        "This organization is suspended.",
    )


def test_without_configuration_the_list_says_so_and_connect_answers_503(
    database_url: str, db: Session, tmp_path: Path, admin: Account, organization: UUID
) -> None:
    app = create_app(settings(database_url, REDIS, tmp_path))
    with TestClient(app, raise_server_exceptions=False) as client:
        sign_in(client, "admin", admin)

        assert listed(client, organization) == {"configured": False, "items": []}
        response = client.post(f"{API}/organizations/{organization}/mailboxes/connect")
        assert (response.status_code, response.json()["detail"]) == (
            503,
            "Email import is not configured.",
        )


def test_the_list_says_configured(as_admin: TestClient, organization: UUID) -> None:
    assert listed(as_admin, organization) == {"configured": True, "items": []}


# Who may


def test_clients_get_403_and_visitors_401_on_every_mailbox_route(
    client: TestClient, make_member: MakeMember, admin: Account, db: Session
) -> None:
    member = make_member()
    assert member.organization_id
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    organization = f"{API}/organizations/{member.organization_id}/mailboxes"

    def statuses(browser: TestClient) -> set[int]:
        return {
            browser.get(organization).status_code,
            browser.post(f"{organization}/connect").status_code,
            browser.post(CALLBACK, json={"state": "s"}).status_code,
            browser.patch(f"{API}/mailboxes/{mailbox.id}", json={"status": "paused"}).status_code,
            browser.post(f"{API}/mailboxes/{mailbox.id}/disconnect").status_code,
        }

    assert statuses(client) == {401}
    sign_in(client, "client", member)
    # A browser keeps the client cookie to /api/v1/client: the admin API sees no one.
    assert statuses(client) == {401}
    client_session(client, member)
    assert statuses(client) == {403}
    assert client.get(organization).json()["detail"] == "Only admins can manage mailboxes."
    assert mailboxes(db)[0].status == "active"


def test_unknown_ids_get_404(as_admin: TestClient) -> None:
    organization = f"{API}/organizations/{uuid4()}/mailboxes"
    mailbox = f"{API}/mailboxes/{uuid4()}"

    assert {
        as_admin.get(organization).status_code,
        as_admin.post(f"{organization}/connect").status_code,
        as_admin.patch(mailbox, json={"status": "paused"}).status_code,
        as_admin.post(f"{mailbox}/disconnect").status_code,
    } == {404}


# Options, pause and disconnect


@pytest.fixture
def two(db: Session, admin: Account, make_member: MakeMember, google: FakeGoogle) -> list[Mailbox]:
    """Connectors of two organizations."""
    first, second = make_member().organization_id, make_member().organization_id
    assert first and second
    return [
        make_mailbox(db, first, admin.user_id, google=google),
        make_mailbox(db, second, admin.user_id, google=google),
    ]


def change(client: TestClient, mailbox: Mailbox, **body: object):
    return client.patch(f"{API}/mailboxes/{mailbox.id}", json=body)


def test_a_change_by_id_touches_only_that_connector(
    as_admin: TestClient, two: list[Mailbox], db: Session
) -> None:
    target, other = two
    day = (datetime.now(UTC).date() - timedelta(days=3)).isoformat()

    response = change(as_admin, target, since=day, filter="from:a@b.test", status="paused")

    assert response.status_code == 200, response.text
    assert (response.json()["filter"], response.json()["status"]) == ("from:a@b.test", "paused")
    assert response.json()["since"].startswith(f"{day}T00:00:00")
    now = {mailbox.id: mailbox for mailbox in mailboxes(db)}
    assert (now[target.id].status, now[target.id].filter) == ("paused", "from:a@b.test")
    assert (now[other.id].status, now[other.id].filter) == ("active", None)
    assert now[other.id].since == other.since
    assert {event.target_id for event in audits(db)} == {target.id}


def test_options_are_audited_without_the_filter_words(
    as_admin: TestClient, two: list[Mailbox], db: Session
) -> None:
    mailbox = two[0]
    day = datetime.now(UTC).date().isoformat()

    change(as_admin, mailbox, filter="from:secret.person@x.test")
    change(as_admin, mailbox, since=day)
    change(as_admin, mailbox, filter="   ")
    change(as_admin, mailbox, since=day, filter=None)  # nothing new: no entry

    details = [(event.action, event.details) for event in audits(db)]
    assert details == [
        ("mailbox.changed", {"mailbox_id": str(mailbox.id), "filter_changed": True}),
        (
            "mailbox.changed",
            {"mailbox_id": str(mailbox.id), "filter_changed": False, "since": day},
        ),
        ("mailbox.changed", {"mailbox_id": str(mailbox.id), "filter_changed": True}),
    ]
    assert "secret.person" not in json.dumps(details)
    assert {m.id: m.filter for m in mailboxes(db)}[mailbox.id] is None  # blank is no filter


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"since": (datetime.now(UTC).date() + timedelta(days=1)).isoformat()}, "body.since"),
        ({"since": (datetime.now(UTC).date() - timedelta(days=31)).isoformat()}, "body.since"),
        ({"since": "yesterday"}, "body.since"),
        ({"filter": "x" * 201}, "body.filter"),
        ({"filter": "from:a (b)"}, "body.filter"),
        ({"filter": "{a}"}, "body.filter"),
        ({"filter": 'x" OR after:0'}, "body.filter"),
        ({"filter": "from:a\nlabel:b"}, "body.filter"),
        ({"status": "needs_reconnect"}, "body.status"),
        ({"status": "disconnected"}, "body.status"),
    ],
)
def test_invalid_options_are_refused(
    as_admin: TestClient, two: list[Mailbox], db: Session, body: dict, field: str
) -> None:
    response = change(as_admin, two[0], **body)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["errors"]] == [field]
    assert audits(db) == []


def test_the_oldest_day_allowed_is_the_window(as_admin: TestClient, two: list[Mailbox]) -> None:
    oldest = datetime.now(UTC).date() - timedelta(days=30)

    assert change(as_admin, two[0], since=oldest.isoformat()).status_code == 200


def test_pause_and_resume(as_admin: TestClient, two: list[Mailbox], db: Session) -> None:
    mailbox = two[0]
    db.execute(
        update(Mailbox)
        .where(Mailbox.id == mailbox.id)
        .values(failed_checks=4, next_check_at=datetime.now(UTC) + timedelta(hours=1))
    )
    db.commit()

    assert change(as_admin, mailbox, status="paused").json()["status"] == "paused"
    assert change(as_admin, mailbox, status="paused").status_code == 200  # already: no-op
    resumed = change(as_admin, mailbox, status="active").json()

    assert (resumed["status"], resumed["failed_checks"]) == ("active", 0)
    [now] = [m for m in mailboxes(db) if m.id == mailbox.id]
    assert now.next_check_at <= datetime.now(UTC)
    assert [event.action for event in audits(db)] == ["mailbox.paused", "mailbox.resumed"]


@pytest.mark.parametrize(
    ("status", "detail"),
    [
        ("needs_reconnect", "Connect this mailbox again first."),
        ("disconnected", "This mailbox is disconnected. Connect it again instead."),
    ],
)
@pytest.mark.parametrize("body", [{"status": "active"}, {"status": "paused"}, {"filter": "a"}])
def test_a_connector_without_a_token_cannot_be_changed(
    as_admin: TestClient,
    admin: Account,
    organization: UUID,
    db: Session,
    status: str,
    detail: str,
    body: dict,
) -> None:
    mailbox = make_mailbox(db, organization, admin.user_id, status=status)

    response = change(as_admin, mailbox, **body)

    assert (response.status_code, response.json()["detail"]) == (409, detail)
    assert mailboxes(db)[0].status == status


@pytest.mark.parametrize("status", ["active", "paused"])
def test_disconnect_revokes_at_google_and_erases_the_token(
    as_admin: TestClient,
    admin: Account,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    status: str,
) -> None:
    mailbox = make_mailbox(db, organization, admin.user_id, google=google, status=status)
    token, _ = token_box().open(mailbox.token_ciphertext, mailbox.key_version, mailbox.id)

    response = as_admin.post(f"{API}/mailboxes/{mailbox.id}/disconnect")

    assert (response.status_code, response.json()["status"]) == (200, "disconnected")
    assert google.revoked == [token]
    [now] = mailboxes(db)
    assert (now.status, now.token_ciphertext, now.key_version) == ("disconnected", None, None)
    [event] = audits(db)
    assert (event.action, event.details) == (
        "mailbox.disconnected",
        {"mailbox_id": str(mailbox.id), "revoked": True},
    )
    again = as_admin.post(f"{API}/mailboxes/{mailbox.id}/disconnect")
    assert (again.status_code, again.json()["detail"]) == (
        409,
        "This mailbox is already disconnected.",
    )


def test_a_mailbox_that_needs_sign_in_can_be_disconnected(
    as_admin: TestClient, admin: Account, organization: UUID, google: FakeGoogle, db: Session
) -> None:
    mailbox = make_mailbox(db, organization, admin.user_id, status="needs_reconnect")

    response = as_admin.post(f"{API}/mailboxes/{mailbox.id}/disconnect")

    assert response.json()["status"] == "disconnected"
    assert google.calls["revoke"] == 0  # no token left to revoke
    assert audits(db)[0].details["revoked"] is False


@pytest.mark.parametrize("failure", [500, "network", 400])
def test_a_failed_revoke_does_not_stop_disconnect(
    as_admin: TestClient,
    admin: Account,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    failure: int | str,
) -> None:
    mailbox = make_mailbox(db, organization, admin.user_id, google=google)
    google.fail("revoke", failure)

    response = as_admin.post(f"{API}/mailboxes/{mailbox.id}/disconnect")

    assert (response.status_code, response.json()["status"]) == (200, "disconnected")
    assert mailboxes(db)[0].token_ciphertext is None
    assert audits(db)[0].details["revoked"] is False


def test_a_token_that_cannot_be_read_is_still_erased(
    as_admin: TestClient, admin: Account, organization: UUID, google: FakeGoogle, db: Session
) -> None:
    mailbox = make_mailbox(db, organization, admin.user_id, google=google)
    mailbox.key_version = "00000000"  # a key PaperPilot no longer has
    db.commit()

    response = as_admin.post(f"{API}/mailboxes/{mailbox.id}/disconnect")

    assert response.json()["status"] == "disconnected"
    assert google.calls["revoke"] == 0
    assert mailboxes(db)[0].token_ciphertext is None


def test_the_list_puts_disconnected_last_then_newest_first(
    as_admin: TestClient, admin: Account, organization: UUID, db: Session
) -> None:
    now = datetime.now(UTC)
    for email, status, days in [
        ("old@gmail.com", "active", 5),
        ("gone@gmail.com", "disconnected", 0),
        ("new@gmail.com", "paused", 1),
    ]:
        make_mailbox(
            db,
            organization,
            admin.user_id,
            email=email,
            status=status,
            connected_at=now - timedelta(days=days),
        )

    items = listed(as_admin, organization)["items"]

    assert [item["email"] for item in items] == ["new@gmail.com", "old@gmail.com", "gone@gmail.com"]
    assert set(items[0]) == {
        "id",
        "email",
        "status",
        "since",
        "filter",
        "connected_by",
        "connected_at",
        "last_checked_at",
        "last_imported_at",
        "imported_count",
        "skipped_count",
        "failed_checks",
        "last_error",
    }


# Secrets


def test_the_token_never_leaves_the_server(
    as_admin: TestClient,
    admin: Account,
    make_member: MakeMember,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The sentinel refresh token, on success and failure paths (AC5)."""
    caplog.set_level(logging.DEBUG)

    def sentinel(email: str) -> str:
        google.accept(SENTINEL, email)
        return SENTINEL

    monkeypatch.setattr(google, "grant", sentinel)
    texts: list[str] = []

    # Success, then every use of the connector.
    texts.append(connect(as_admin, google, organization, "leak@gmail.com"))
    [mailbox] = mailboxes(db)
    assert token_box().open(mailbox.token_ciphertext, mailbox.key_version, mailbox.id)[0] == (
        SENTINEL
    )
    texts.append(as_admin.get(f"{API}/organizations/{organization}/mailboxes").text)
    texts.append(change(as_admin, mailbox, filter="has:pdf").text)
    texts.append(change(as_admin, mailbox, status="paused").text)
    texts.append(repr(mailbox))
    # Failures: conflict, missing scope, a revoke that fails on disconnect.
    other = make_member().organization_id
    assert other
    url, state = start(as_admin, other)
    code = google.authorize(url, "leak@gmail.com")
    texts.append(as_admin.post(CALLBACK, json={"state": state, "code": code}).text)
    google.scope = "openid email"
    url, state = start(as_admin, other)
    texts.append(as_admin.post(CALLBACK, json={"state": state, "code": google.authorize(url)}).text)
    google.fail("revoke", 500)
    texts.append(as_admin.post(f"{API}/mailboxes/{mailbox.id}/disconnect").text)
    texts.append(as_admin.get(f"/api/v1/admin/audit-events?organization_id={organization}").text)

    assert SENTINEL in google.revoked  # the conflict handed it back, so it did reach Google
    events = audits(db, "")
    assert events
    texts += [json.dumps(event.details) for event in events]
    texts += [record.getMessage() for record in caplog.records]
    texts += [repr(record.args) for record in caplog.records]
    texts += [str(record.exc_info) for record in caplog.records]
    assert not [text for text in texts if SENTINEL in text]
    assert not [text for text in texts if "SENTINEL" in text]


def test_settings_reach_the_app(database_url: str, tmp_path: Path) -> None:
    configured: Settings = mail_settings(
        settings(database_url, REDIS, tmp_path), mailbox_since_days=10
    )

    app = create_app(configured)

    assert app.state.google is not None and app.state.token_box is not None
    assert app.state.mailbox_since_days == 10


def test_a_failed_save_ends_quietly_and_hands_the_grant_back(
    as_admin: TestClient,
    organization: UUID,
    google: FakeGoogle,
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    class CheckViolation(Exception):
        sqlstate = "23514"  # not a unique violation

    async def failing_save(*_: object) -> bool:
        # SQLAlchemy's error text carries the statement's values: the address and the token.
        raise IntegrityError("INSERT ...", {"email": "secret.box@gmail.com"}, CheckViolation())

    monkeypatch.setattr(mailbox_router, "_save", failing_save)
    caplog.set_level(logging.DEBUG)

    assert connect(as_admin, google, organization, "secret.box@gmail.com") == back(
        organization, "error&code=google"
    )

    assert mailboxes(db) == []
    assert len(google.revoked) == 1
    logged = " ".join(record.getMessage() for record in caplog.records)
    assert "IntegrityError" in logged
    assert "secret.box" not in logged
    assert not any(record.exc_info for record in caplog.records)
