from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from tests.conftest import Account, MakeMember, new_browser, sign_in

ORGANIZATIONS = "/api/v1/admin/organizations"


@pytest.fixture
def as_admin(client: TestClient, admin: Account) -> TestClient:
    sign_in(client, "admin", admin)
    return client


@pytest.fixture
def portal(client: TestClient) -> TestClient:
    """A second browser, for the client side."""
    return new_browser(client)


def create(client: TestClient, name: str = "Acme", **more: str) -> dict:
    response = client.post(ORGANIZATIONS, json={"name": name, "country": "GB", **more})
    assert response.status_code == 201, response.text
    return response.json()


def test_onboarding_an_organization(as_admin: TestClient) -> None:
    created = create(as_admin, "  Acme  ")

    assert (created["name"], created["country"], created["status"]) == ("Acme", "GB", "active")
    assert (created["user_count"], created["invoice_count"]) == (0, 0)
    assert as_admin.get(f"{ORGANIZATIONS}/{created['id']}").json() == created
    prompts = as_admin.get(f"{ORGANIZATIONS}/{created['id']}/prompts").json()
    assert prompts["total"] == 1 and "invoice" in prompts["items"][0]["body"]


def test_list_is_sorted_searchable_and_paged(as_admin: TestClient) -> None:
    for name in ("banana", "Apple", "100% Fruit"):
        create(as_admin, name)

    def names(query: str) -> tuple[list[str], int]:
        page = as_admin.get(f"{ORGANIZATIONS}{query}").json()
        return [item["name"] for item in page["items"]], page["total"]

    assert names("") == (["100% Fruit", "Apple", "banana"], 3)
    assert names("?limit=1&offset=1") == (["Apple"], 3)
    assert names("?search=APP") == (["Apple"], 1)
    assert names("?search=%25") == (["100% Fruit"], 1)  # a percent sign is not a wildcard


def test_duplicate_name_is_refused_on_create_and_rename(as_admin: TestClient) -> None:
    create(as_admin, "Acme")
    other = create(as_admin, "Other")

    again = as_admin.post(ORGANIZATIONS, json={"name": "ACME", "country": "GB"})
    renamed = as_admin.patch(f"{ORGANIZATIONS}/{other['id']}", json={"name": "acme"})

    assert (again.status_code, renamed.status_code) == (409, 409)
    assert as_admin.get(f"{ORGANIZATIONS}/{other['id']}").json()["name"] == "Other"


def test_rename_returns_the_new_name(as_admin: TestClient) -> None:
    organization = create(as_admin)

    changed = as_admin.patch(f"{ORGANIZATIONS}/{organization['id']}", json={"name": "Acme Ltd"})

    assert changed.json() == {**organization, "name": "Acme Ltd"}


@pytest.mark.parametrize(
    "bad", [{"name": " "}, {"country": "gbr"}, {"prompt": ""}, {"name": "x" * 201}]
)
def test_invalid_organizations_are_refused(as_admin: TestClient, bad: dict) -> None:
    response = as_admin.post(ORGANIZATIONS, json={"name": "Acme", "country": "GB", **bad})

    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == f"body.{next(iter(bad))}"


def test_suspending_ends_access_and_reactivating_needs_a_new_sign_in(
    as_admin: TestClient, portal: TestClient, make_member: MakeMember
) -> None:
    member = make_member()
    sign_in(portal, "client", member)
    url = f"{ORGANIZATIONS}/{member.organization_id}"

    as_admin.patch(url, json={"status": "suspended"})
    assert portal.get("/api/v1/client/auth/me").status_code == 401

    as_admin.patch(url, json={"status": "active"})
    assert portal.get("/api/v1/client/auth/me").status_code == 401
    sign_in(portal, "client", member)
    assert portal.get("/api/v1/client/auth/me").status_code == 200


def test_disabling_a_user_ends_only_their_access(
    as_admin: TestClient, make_member: MakeMember
) -> None:
    leaver = make_member()
    colleague = make_member(leaver.organization_id)
    browsers = []
    for account in (leaver, colleague):
        browser = new_browser(as_admin)
        sign_in(browser, "client", account)
        browsers.append(browser)

    response = as_admin.patch(f"/api/v1/admin/users/{leaver.user_id}", json={"is_active": False})

    assert response.json()["is_active"] is False
    assert [b.get("/api/v1/client/auth/me").status_code for b in browsers] == [401, 200]


def test_users_are_listed_per_organization(as_admin: TestClient, make_member: MakeMember) -> None:
    member = make_member()
    make_member()

    page = as_admin.get(f"{ORGANIZATIONS}/{member.organization_id}/users").json()

    assert [user["id"] for user in page["items"]] == [str(member.user_id)]
    assert page["total"] == 1


def test_duplicate_email_and_weak_password_are_refused(
    as_admin: TestClient, make_member: MakeMember
) -> None:
    member = make_member()
    users = f"{ORGANIZATIONS}/{member.organization_id}/users"
    person = {"email": member.email.upper(), "full_name": "Copy", "password": "long enough 123"}

    assert as_admin.post(users, json=person).status_code == 409
    weak = as_admin.post(users, json={**person, "email": "a@example.com", "password": "short"})
    assert weak.status_code == 422
    assert weak.json()["errors"][0]["field"] == "body.password"


def test_the_super_admin_cannot_be_disabled_as_a_user(as_admin: TestClient, admin: Account) -> None:
    response = as_admin.patch(f"/api/v1/admin/users/{admin.user_id}", json={"is_active": False})

    assert response.status_code == 404


def test_each_saved_prompt_is_a_new_version(as_admin: TestClient) -> None:
    url = f"{ORGANIZATIONS}/{create(as_admin, prompt='First')['id']}/prompts"

    assert as_admin.post(url, json={"body": "Second"}).json()["version"] == 2

    versions = as_admin.get(url).json()["items"]
    assert [(p["version"], p["body"], p["created_by"]) for p in versions] == [
        (2, "Second", "Alex Example"),
        (1, "First", "Alex Example"),
    ]


def test_a_prompt_version_keeps_its_required_fields(as_admin: TestClient) -> None:
    url = f"{ORGANIZATIONS}/{create(as_admin)['id']}/prompts"
    header = [{"key": "invoice_number", "label": "Invoice number"}]
    line = [{"key": "hsn_code", "label": "HSN code"}, {"key": "gst_rate", "label": "GST rate"}]

    saved = as_admin.post(
        url, json={"body": "Read it.", "header_fields": header, "line_fields": line}
    )

    assert saved.status_code == 201
    assert (saved.json()["header_fields"], saved.json()["line_fields"]) == (header, line)
    newest, first = as_admin.get(url).json()["items"]
    assert (newest["header_fields"], newest["line_fields"]) == (header, line)
    assert (first["header_fields"], first["line_fields"]) == ([], [])


@pytest.mark.parametrize(
    "fields",
    [
        [{"key": "Invoice Number", "label": "Invoice number"}],
        [{"key": "total", "label": ""}],
        [{"key": "total", "label": "Total"}, {"key": "total", "label": "Grand total"}],
        [{"key": f"field_{n}", "label": "F"} for n in range(61)],
    ],
)
def test_required_fields_must_be_usable(as_admin: TestClient, fields: list[dict]) -> None:
    url = f"{ORGANIZATIONS}/{create(as_admin)['id']}/prompts"

    for level in ("header_fields", "line_fields"):
        assert as_admin.post(url, json={"body": "x", level: fields}).status_code == 422


def test_prompts_saved_at_the_same_moment_get_different_versions(as_admin: TestClient) -> None:
    url = f"{ORGANIZATIONS}/{create(as_admin)['id']}/prompts"

    with ThreadPoolExecutor(4) as pool:
        saved = list(pool.map(lambda n: as_admin.post(url, json={"body": f"v{n}"}), range(4)))

    assert sorted(response.json()["version"] for response in saved) == [2, 3, 4, 5]


def test_changes_are_audited_without_prompt_text(as_admin: TestClient, admin: Account) -> None:
    organization = create(as_admin, "Acme", prompt="top secret instructions")
    as_admin.patch(f"{ORGANIZATIONS}/{organization['id']}", json={"status": "suspended"})
    as_admin.post(f"{ORGANIZATIONS}/{organization['id']}/prompts", json={"body": "more top secret"})
    create(as_admin, "Elsewhere")

    page = as_admin.get(f"/api/v1/admin/audit-events?organization_id={organization['id']}").json()

    assert [(e["action"], e["actor"], e["organization"]) for e in page["items"]] == [
        ("prompt.saved", admin.email, "Acme"),
        ("organization.changed", admin.email, "Acme"),
        ("organization.created", admin.email, "Acme"),
    ]
    assert page["items"][1]["details"] == {"status": "suspended"}
    assert "top secret" not in str(page)


def test_unknown_organization_is_404_everywhere(as_admin: TestClient) -> None:
    url = f"{ORGANIZATIONS}/{uuid4()}"
    person = {"email": "a@example.com", "full_name": "A", "password": "long enough 123"}

    assert as_admin.get(url).status_code == 404
    assert as_admin.patch(url, json={"name": "X"}).status_code == 404
    assert as_admin.get(f"{url}/users").status_code == 404
    assert as_admin.post(f"{url}/users", json=person).status_code == 404
    assert as_admin.get(f"{url}/prompts").status_code == 404
    assert as_admin.post(f"{url}/prompts", json={"body": "X"}).status_code == 404


def test_no_admin_endpoint_is_open_to_visitors_or_clients(
    client: TestClient, make_member: MakeMember
) -> None:
    """Walks the API description, so a new admin endpoint is covered without a new test."""
    paths = client.get("/api/v1/openapi.json").json()["paths"]
    endpoints = [
        (method, path.format_map({key: UUID(int=0) for key in _parameters(path)}))
        for path, methods in paths.items()
        for method in methods
        if path.startswith("/api/v1/admin/") and "/auth/log" not in path
    ]
    assert len(endpoints) >= 10

    def statuses() -> set[int]:
        return {client.request(method, path, json={}).status_code for method, path in endpoints}

    assert statuses() == {401}
    sign_in(client, "client", make_member())
    assert statuses() == {401}


def _parameters(path: str) -> list[str]:
    return [part[1:-1] for part in path.split("/") if part.startswith("{")]


ADMINS = "/api/v1/admin/admins"


def test_an_admin_adds_admins_who_can_sign_in_only_as_admins(
    as_admin: TestClient, admin: Account
) -> None:
    body = {"email": "Ravi@PaperPilot.example", "full_name": "Ravi Kumar", "password": "x" * 12}
    response = as_admin.post(ADMINS, json=body)
    assert response.status_code == 201, response.text
    assert response.json()["email"] == "ravi@paperpilot.example"

    listed = as_admin.get(ADMINS).json()
    assert listed["total"] == 2
    assert {a["email"] for a in listed["items"]} == {admin.email, "ravi@paperpilot.example"}

    login = {"email": "ravi@paperpilot.example", "password": "x" * 12}
    browser = new_browser(as_admin)
    assert browser.post("/api/v1/admin/auth/login", json=login).status_code == 200
    assert new_browser(as_admin).post("/api/v1/client/auth/login", json=login).status_code == 401

    assert as_admin.post(ADMINS, json=body).status_code == 409
    assert (
        as_admin.post(
            ADMINS, json={**body, "email": "a@b.example", "password": "short"}
        ).status_code
        == 422
    )
    # Organization users are not admins.
    assert as_admin.get(ADMINS).json()["total"] == 2


def test_disabling_an_admin_ends_their_access_but_never_your_own(
    as_admin: TestClient, admin: Account, make_member: MakeMember
) -> None:
    body = {"email": "lee@paperpilot.example", "full_name": "Lee Chan", "password": "y" * 12}
    other = as_admin.post(ADMINS, json=body).json()
    browser = new_browser(as_admin)
    browser.post(
        "/api/v1/admin/auth/login", json={"email": body["email"], "password": body["password"]}
    )
    assert browser.get("/api/v1/admin/auth/me").status_code == 200

    response = as_admin.patch(f"{ADMINS}/{other['id']}", json={"is_active": False})
    assert response.json()["is_active"] is False
    assert browser.get("/api/v1/admin/auth/me").status_code == 401

    yourself = as_admin.patch(f"{ADMINS}/{admin.user_id}", json={"is_active": False})
    assert yourself.status_code == 409
    assert "yourself" in yourself.json()["detail"]
    assert as_admin.get("/api/v1/admin/auth/me").status_code == 200

    assert as_admin.patch(f"{ADMINS}/{other['id']}", json={"is_active": True}).json()["is_active"]
    member = make_member()
    assert (
        as_admin.patch(f"{ADMINS}/{member.user_id}", json={"is_active": False}).status_code == 404
    )

    actions = [e["action"] for e in as_admin.get("/api/v1/admin/audit-events").json()["items"]]
    assert {"admin.created", "admin.disabled", "admin.enabled"} <= set(actions)
