"""The Google client against the fake Google (AC1's sign-in URL, AC15's fake): every call, and
every class of failure, with nothing of Google's answer or of a token in an error."""

import hashlib
from base64 import urlsafe_b64encode
from urllib.parse import parse_qs, urlsplit

import pytest
import requests

from app.modules.mailboxes.gmail import (
    AUTHORIZE_URL,
    GMAIL_READONLY,
    Google,
    GoogleError,
    GoogleRefused,
    GoogleUnavailable,
    code_challenge,
    decode_data,
    new_state,
    new_verifier,
)
from tests.conftest import REDIS, settings
from tests.modules.google_fake import (
    CLIENT_ID,
    PDF,
    REDIRECT_URI,
    SENTINEL,
    FakeAttachment,
    FakeGoogle,
    mail_settings,
    make_google,
)

EMAIL = "invoices@gmail.com"


@pytest.fixture
def fake() -> FakeGoogle:
    return FakeGoogle(EMAIL)


@pytest.fixture
def google(fake: FakeGoogle) -> Google:
    return make_google(fake)


def _query(url: str) -> dict[str, str]:
    return {key: values[0] for key, values in parse_qs(urlsplit(url).query).items()}


def test_the_sign_in_url_asks_for_read_only_gmail_with_pkce(google: Google) -> None:
    state, verifier = new_state(), new_verifier()
    url = google.authorize_url(state, verifier)
    assert url.startswith(AUTHORIZE_URL + "?")
    query = _query(url)
    assert query["response_type"] == "code"
    assert query["client_id"] == CLIENT_ID
    assert query["redirect_uri"] == REDIRECT_URI
    assert query["scope"].split() == ["openid", "email", GMAIL_READONLY]
    assert query["access_type"] == "offline"
    assert query["prompt"] == "consent"
    assert query["state"] == state
    assert query["code_challenge_method"] == "S256"
    digest = hashlib.sha256(verifier.encode()).digest()
    assert query["code_challenge"] == urlsafe_b64encode(digest).rstrip(b"=").decode()
    assert query["code_challenge"] == code_challenge(verifier)
    # The verifier itself never leaves the server.
    assert verifier not in url


def test_states_and_verifiers_are_random_and_long_enough() -> None:
    states = {new_state() for _ in range(20)}
    verifiers = {new_verifier() for _ in range(20)}
    assert len(states) == len(verifiers) == 20
    assert all(len(state) >= 43 for state in states)
    assert all(43 <= len(verifier) <= 128 for verifier in verifiers)


def test_a_sign_in_gives_tokens_and_the_granted_scopes(fake: FakeGoogle, google: Google) -> None:
    verifier = new_verifier()
    code = fake.authorize(google.authorize_url(new_state(), verifier))
    tokens = google.exchange(code, verifier)
    assert tokens.refresh_token and tokens.access_token
    assert tokens.can_read_mail
    assert tokens.refresh_token not in repr(tokens) and tokens.access_token not in repr(tokens)
    assert google.profile(tokens.access_token) == EMAIL
    assert fake.calls["token"] == fake.calls["profile"] == 1


def test_a_wrong_verifier_is_refused(fake: FakeGoogle, google: Google) -> None:
    code = fake.authorize(google.authorize_url(new_state(), new_verifier()))
    with pytest.raises(GoogleRefused):
        google.exchange(code, new_verifier())


def test_a_code_works_once(fake: FakeGoogle, google: Google) -> None:
    verifier = new_verifier()
    code = fake.authorize(google.authorize_url(new_state(), verifier))
    google.exchange(code, verifier)
    with pytest.raises(GoogleRefused):
        google.exchange(code, verifier)


def test_a_sign_in_without_a_refresh_token_or_gmail_scope_says_so(
    fake: FakeGoogle, google: Google
) -> None:
    fake.give_refresh_token = False
    fake.scope = "openid email"
    verifier = new_verifier()
    tokens = google.exchange(fake.authorize(google.authorize_url("s", verifier)), verifier)
    assert tokens.refresh_token is None
    assert not tokens.can_read_mail


def test_a_wrong_client_secret_is_an_error_but_not_a_lost_grant(fake: FakeGoogle) -> None:
    google = Google(CLIENT_ID, "wrong", REDIRECT_URI, fake.session())
    with pytest.raises(GoogleError) as error:
        google.refresh(fake.grant(EMAIL))
    assert type(error.value) is GoogleError and error.value.status == 401


def test_refresh_gives_an_access_token_that_reads_mail(fake: FakeGoogle, google: Google) -> None:
    access = google.refresh(fake.grant(EMAIL))
    assert google.profile(access) == EMAIL
    assert fake.calls["refresh"] == 1


def test_a_revoked_token_no_longer_refreshes(fake: FakeGoogle, google: Google) -> None:
    fake.accept(SENTINEL, EMAIL)
    google.revoke(SENTINEL)
    assert fake.revoked == [SENTINEL]
    with pytest.raises(GoogleRefused) as error:
        google.refresh(SENTINEL)
    assert SENTINEL not in str(error.value) and "revoked" not in str(error.value)
    # Revoking twice: Google answers 400, which the caller treats as best effort.
    with pytest.raises(GoogleError):
        google.revoke(SENTINEL)
    assert fake.calls["revoke"] == 2


def test_listing_follows_every_page_newest_first(fake: FakeGoogle, google: Google) -> None:
    sent = [fake.add_message(EMAIL, FakeAttachment(f"{n}.pdf", PDF)).id for n in range(7)]
    fake.page_size_cap = 3
    access = google.refresh(fake.grant(EMAIL))
    query = "has:attachment filename:pdf after:0"
    assert google.list_messages(access, query) == list(reversed(sent))
    assert fake.calls["list"] == 3
    assert fake.queries == [query] * 3


def test_listing_stops_at_the_page_cap(fake: FakeGoogle, google: Google) -> None:
    for n in range(10):
        fake.add_message(EMAIL, FakeAttachment(f"{n}.pdf", PDF))
    fake.page_size_cap = 2
    access = google.refresh(fake.grant(EMAIL))
    assert len(google.list_messages(access, "q", max_pages=3)) == 6
    assert fake.calls["list"] == 3


def test_an_empty_mailbox_lists_nothing(fake: FakeGoogle, google: Google) -> None:
    assert google.list_messages(google.refresh(fake.grant(EMAIL)), "q") == []


def test_a_message_and_its_attachments_are_read(fake: FakeGoogle, google: Google) -> None:
    message = fake.add_message(
        EMAIL,
        FakeAttachment("invoice.pdf", PDF),
        FakeAttachment("inline.pdf", PDF + b"inline", inline=True),
        subject="Invoice 0912",
    )
    access = google.refresh(fake.grant(EMAIL))
    full = google.message(access, message.id)
    headers = {header["name"]: header["value"] for header in full["payload"]["headers"]}
    assert headers["Subject"] == "Invoice 0912"
    parts = [part for part in full["payload"]["parts"] if part["filename"]]
    assert [part["filename"] for part in parts] == ["invoice.pdf", "inline.pdf"]
    assert google.attachment(access, message.id, parts[0]["body"]["attachmentId"]) == PDF
    assert decode_data(parts[1]["body"]["data"]) == PDF + b"inline"
    assert fake.calls["get"] == fake.calls["attachment"] == 1


def test_bad_base64_is_a_value_error_with_fixed_text() -> None:
    with pytest.raises(ValueError, match="not valid base64url"):
        decode_data("a")


@pytest.mark.parametrize(
    ("operation", "outcome", "failure"),
    [
        ("list", 429, GoogleUnavailable),
        ("list", 500, GoogleUnavailable),
        ("get", 503, GoogleUnavailable),
        ("attachment", "network", GoogleUnavailable),
        ("list", "rate_limit", GoogleUnavailable),
        ("profile", 401, GoogleRefused),
        ("get", 404, GoogleError),
        ("list", 400, GoogleError),
        ("list", 403, GoogleError),
        ("refresh", "invalid_grant", GoogleRefused),
        ("refresh", 500, GoogleUnavailable),
        ("refresh", "network", GoogleUnavailable),
        ("token", 400, GoogleError),
        ("revoke", 503, GoogleUnavailable),
    ],
)
def test_each_failure_has_its_class_and_fixed_text(
    fake: FakeGoogle, google: Google, operation: str, outcome: int | str, failure: type
) -> None:
    message = fake.add_message(EMAIL, FakeAttachment("a.pdf", PDF))
    access = google.refresh(fake.accept(SENTINEL, EMAIL) or SENTINEL)
    fake.fail(operation, outcome)
    calls = {
        "list": lambda: google.list_messages(access, "q"),
        "get": lambda: google.message(access, message.id),
        "attachment": lambda: google.attachment(access, message.id, "att1"),
        "profile": lambda: google.profile(access),
        "refresh": lambda: google.refresh(SENTINEL),
        "token": lambda: google.exchange("code", "verifier"),
        "revoke": lambda: google.revoke(SENTINEL),
    }
    with pytest.raises(GoogleError) as error:
        calls[operation]()
    assert type(error.value) is failure
    text = str(error.value)
    assert text in {
        "Google did not answer.",
        "Google no longer accepts this sign-in.",
        f"Google refused a request (HTTP {error.value.status}).",
    }
    # Nothing of the request or the answer: no token, no "fake" message, no network detail.
    for secret in (SENTINEL, access, "fake", "invalid_grant", "rateLimitExceeded"):
        assert secret not in text and secret not in repr(error.value)
    # No underlying exception (whose text could hold the request) is shown with it.
    shown_context = error.value.__context__ and not error.value.__suppress_context__
    assert error.value.__cause__ is None and not shown_context


def test_after_a_failure_the_next_call_works(fake: FakeGoogle, google: Google) -> None:
    access = google.refresh(fake.grant(EMAIL))
    fake.fail("list", 429, 500)
    for _ in range(2):
        with pytest.raises(GoogleUnavailable):
            google.list_messages(access, "q")
    assert google.list_messages(access, "q") == []
    assert fake.calls["list"] == 3


def test_an_unreadable_answer_is_unavailable() -> None:
    class Broken(requests.adapters.BaseAdapter):
        def send(self, request: requests.PreparedRequest, **_: object) -> requests.Response:
            response = requests.Response()
            response.status_code = 200
            response._content = b"<html>not json</html>"
            response.request = request
            return response

        def close(self) -> None:
            pass

    session = requests.Session()
    session.mount("https://", Broken())
    with pytest.raises(GoogleUnavailable):
        Google(CLIENT_ID, "secret", REDIRECT_URI, session).profile("token")


def test_the_client_comes_from_the_settings(database_url: str) -> None:
    base = settings(database_url, REDIS)
    assert Google.from_settings(base) is None
    google = Google.from_settings(mail_settings(base))
    assert google is not None and google.redirect_uri == REDIRECT_URI
    assert "fake-client-secret" not in repr(google)
