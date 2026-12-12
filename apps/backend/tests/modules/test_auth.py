from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import AuditEvent, Organization, User
from tests.conftest import PASSWORD, PASSWORD_HASH, Account, MakeMember, settings, sign_in


def login(client: TestClient, portal: str, email: str, password: str = PASSWORD):
    return client.post(f"/api/v1/{portal}/auth/login", json={"email": email, "password": password})


def test_super_admin_signs_in_and_out(client: TestClient, admin: Account) -> None:
    response = login(client, "admin", admin.email.upper())

    assert response.status_code == 200
    assert response.json() == {
        "id": str(admin.user_id),
        "email": admin.email,
        "full_name": "Alex Example",
    }
    assert client.get("/api/v1/admin/auth/me").json() == response.json()

    token = client.cookies["paperpilot_admin"]
    assert client.post("/api/v1/admin/auth/logout").status_code == 204
    # The old token itself is dead, not only removed from the browser.
    stolen = {"cookie": f"paperpilot_admin={token}"}
    assert client.get("/api/v1/admin/auth/me", headers=stolen).status_code == 401


def test_client_profile_names_the_organization(client: TestClient, make_member: MakeMember) -> None:
    member = make_member()
    sign_in(client, "client", member)

    profile = client.get("/api/v1/client/auth/me").json()

    assert profile["organization"]["id"] == str(member.organization_id)
    assert "password_hash" not in str(profile)


def test_cookie_is_hidden_from_scripts_and_limited_to_its_portal(
    client: TestClient, app, admin: Account
) -> None:
    app.state.cookie_secure = True

    cookie = login(client, "admin", admin.email).headers["set-cookie"]

    for attribute in ("HttpOnly", "Secure", "SameSite=strict", "Path=/api/v1/admin"):
        assert attribute in cookie


def test_every_failed_sign_in_gets_the_same_answer(
    client: TestClient, db: Session, admin: Account, make_member: MakeMember
) -> None:
    disabled, suspended, member = make_member(), make_member(), make_member()
    db.execute(update(User).where(User.id == disabled.user_id).values(is_active=False))
    db.execute(
        update(Organization)
        .where(Organization.id == suspended.organization_id)
        .values(status="suspended")
    )
    db.commit()

    answers = [
        # New each run: attempts are counted per email in the shared Redis (BUG-002).
        login(client, "client", f"nobody-{uuid4().hex}@example.com"),
        login(client, "client", member.email, "wrong password"),
        login(client, "client", admin.email),
        login(client, "admin", member.email),
        login(client, "client", disabled.email),
        login(client, "client", suspended.email),
    ]

    assert {answer.status_code for answer in answers} == {401}
    assert {answer.json()["detail"] for answer in answers} == {
        "The email or password is not right."
    }
    assert all("set-cookie" not in answer.headers for answer in answers)


def test_sixth_attempt_is_blocked_even_with_the_right_password(
    client: TestClient, admin: Account, make_member: MakeMember
) -> None:
    for _ in range(5):
        assert login(client, "admin", admin.email, "wrong").status_code == 401

    blocked = login(client, "admin", admin.email)

    assert blocked.status_code == 429
    assert 0 < int(blocked.headers["retry-after"]) <= 900
    sign_in(client, "client", make_member())  # others are not affected


def test_successful_sign_in_resets_the_count(client: TestClient, admin: Account) -> None:
    for _ in range(2):
        for _ in range(4):
            login(client, "admin", admin.email, "wrong")
        assert login(client, "admin", admin.email).status_code == 200


@pytest.mark.parametrize("portal", ["admin", "client"])
def test_a_session_only_works_in_its_own_portal(
    client: TestClient, admin: Account, make_member: MakeMember, portal: str
) -> None:
    other = "client" if portal == "admin" else "admin"
    sign_in(client, portal, admin if portal == "admin" else make_member())
    token = client.cookies[f"paperpilot_{portal}"]

    moved = client.get(
        f"/api/v1/{other}/auth/me", headers={"cookie": f"paperpilot_{other}={token}"}
    )

    assert moved.status_code == 401


def test_changes_sent_by_another_site_are_refused(client: TestClient, admin: Account) -> None:
    sign_in(client, "admin", admin)
    organization = {"name": "Evil", "country": "GB"}

    foreign = client.post(
        "/api/v1/admin/organizations",
        json=organization,
        headers={"origin": "https://evil.example"},
    )
    own = client.post(
        "/api/v1/admin/organizations", json=organization, headers={"origin": "http://testserver"}
    )

    assert foreign.status_code == 403
    assert own.status_code == 201


def test_sign_ins_are_audited_without_passwords(
    client: TestClient, db: Session, admin: Account
) -> None:
    login(client, "admin", admin.email, "hunter2 secret")
    login(client, "admin", f"typed-my-password-here-{uuid4().hex}")  # new each run (BUG-002)
    sign_in(client, "admin", admin)

    events = db.scalars(select(AuditEvent).order_by(AuditEvent.id)).all()

    assert [event.action for event in events] == [
        "sign_in.failed",
        "sign_in.failed",
        "sign_in.succeeded",
    ]
    assert events[0].details == {"portal": "admin", "email": admin.email}
    assert events[2].actor_id == admin.user_id
    assert all(event.request_id for event in events)
    assert "hunter2" not in str([event.details for event in events])
    assert "typed-my-password" not in str([event.details for event in events])


def test_passwords_are_stored_as_argon2(client: TestClient, db: Session, admin: Account) -> None:
    sign_in(client, "admin", admin)
    organization = client.post(
        "/api/v1/admin/organizations", json={"name": "Acme", "country": "GB"}
    ).json()

    created = client.post(
        f"/api/v1/admin/organizations/{organization['id']}/users",
        json={"email": "New@Example.com", "full_name": "New", "password": PASSWORD},
    )

    assert created.status_code == 201
    assert "hash" not in created.text and PASSWORD not in created.text
    stored = db.scalar(select(User.password_hash).where(User.email == "new@example.com"))
    assert stored.startswith("$argon2id$") and stored != PASSWORD_HASH


def test_settings_do_not_print_credentials() -> None:
    assert "secret" not in repr(settings("postgresql://user:secret@host/db", "redis://:secret@h"))
