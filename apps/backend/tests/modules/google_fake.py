"""A fake Google for tests (AC15): OAuth and the Gmail calls PaperPilot makes, in memory.

`FakeGoogle` is a requests transport adapter. `fake.session()` gives a `requests.Session` with it
mounted, so the real `Google` client runs against it and no test reaches Google:

    fake = FakeGoogle()
    google = make_google(fake)
    code = fake.authorize(google.authorize_url(state, verifier))   # the consent screen
    tokens = google.exchange(code, verifier)

Mail: `fake.add_message("box@gmail.com", FakeAttachment("a.pdf", PDF), subject=...)`.
Failures: `fake.fail("list", 429)`, `fake.fail("refresh", "invalid_grant")`, `"network"`,
`"rate_limit"` (a 403 rateLimitExceeded) or any status. Each queued failure answers one call.
Every call is counted in `fake.calls[<operation>]`.
"""

import hashlib
import itertools
import json
import re
from base64 import b64encode, urlsafe_b64encode
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import requests
from requests.adapters import BaseAdapter
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.modules.mailboxes.gmail import (
    AUTHORIZE_URL,
    GMAIL_URL,
    REVOKE_URL,
    SCOPES,
    TOKEN_URL,
    Google,
)
from app.modules.mailboxes.models import RUNNING, Mailbox
from app.modules.mailboxes.secrets import TokenBox

CLIENT_ID = "paperpilot-test.apps.googleusercontent.com"
CLIENT_SECRET = "fake-client-secret"  # noqa: S105
REDIRECT_URI = "http://testserver/admin/mailboxes/return"
# Two fixed test keys (32 bytes each), and their base64 for Settings.
KEY = bytes(range(32))
PREVIOUS_KEY = bytes(range(32, 64))
KEY_B64 = b64encode(KEY).decode()
PREVIOUS_KEY_B64 = b64encode(PREVIOUS_KEY).decode()
# A refresh token no log line, response or audit row may ever contain.
SENTINEL = "1//SENTINEL-refresh-token-do-not-leak"
PDF = b"%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n"

Outcome = int | str


@dataclass
class FakeAttachment:
    filename: str
    data: bytes
    mime_type: str = "application/pdf"
    # Inline: the content is in the part's body.data instead of behind an attachment ID.
    inline: bool = False
    # Overrides the size Gmail reports, e.g. to claim a file is too large.
    size: int | None = None


@dataclass
class FakeMessage:
    id: str
    received: datetime
    sender: str
    subject: str
    attachments: list[FakeAttachment] = field(default_factory=list)


@dataclass
class _Grant:
    email: str
    challenge: str | None = None


class FakeGoogle(BaseAdapter):
    def __init__(self, email: str = "invoices@gmail.com") -> None:
        super().__init__()
        # The address that signs in at the next authorize().
        self.email = email
        # The scopes the next sign-in grants, and whether it gives a refresh token.
        self.scope = SCOPES
        self.give_refresh_token = True
        self.calls: Counter[str] = Counter()
        self.queries: list[str] = []
        self.revoked: list[str] = []
        # Messages per address, in the order they arrived.
        self.mail: dict[str, list[FakeMessage]] = {}
        self.page_size_cap = 500
        self._codes: dict[str, _Grant] = {}
        self._refresh: dict[str, str] = {}
        self._access: dict[str, str] = {}
        self._failures: dict[str, list[Outcome]] = {}
        self._ids = itertools.count(1)
        self._clock = datetime(2026, 12, 1, tzinfo=UTC)

    # Arranging

    def session(self) -> requests.Session:
        session = requests.Session()
        session.mount("https://", self)
        session.mount("http://", self)
        return session

    def authorize(self, url: str, email: str | None = None) -> str:
        """What Google's consent screen does: checks the URL, returns a single-use code."""
        parts = urlsplit(url)
        assert f"{parts.scheme}://{parts.netloc}{parts.path}" == AUTHORIZE_URL
        query = {key: values[0] for key, values in parse_qs(parts.query).items()}
        assert query["client_id"] == CLIENT_ID
        assert query["code_challenge_method"] == "S256"
        code = f"code-{next(self._ids)}"
        self._codes[code] = _Grant(email or self.email, query["code_challenge"])
        return code

    def grant(self, email: str) -> str:
        """A live refresh token for `email`, as if it had signed in earlier."""
        token = f"1//refresh-{next(self._ids)}"
        self._refresh[token] = email
        return token

    def accept(self, refresh_token: str, email: str) -> None:
        """Lets the fake honour a refresh token made elsewhere, e.g. SENTINEL."""
        self._refresh[refresh_token] = email

    def add_message(
        self,
        email: str,
        *attachments: FakeAttachment,
        sender: str = "Kaveri Paper <billing@kaveri.test>",
        subject: str = "Invoice",
        received: datetime | None = None,
    ) -> FakeMessage:
        self._clock += timedelta(minutes=1)
        message = FakeMessage(
            id=f"msg{next(self._ids):05d}",
            received=received or self._clock,
            sender=sender,
            subject=subject,
            attachments=list(attachments),
        )
        self.mail.setdefault(email, []).append(message)
        return message

    def fail(self, operation: str, *outcomes: Outcome) -> None:
        """Queues failures for an operation: token, refresh, revoke, profile, list, get,
        attachment. An int is an HTTP status; "invalid_grant", "rate_limit" or "network"."""
        self._failures.setdefault(operation, []).extend(outcomes)

    # Transport

    def close(self) -> None:
        pass

    def send(self, request: requests.PreparedRequest, **kwargs: Any) -> requests.Response:
        url = urlsplit(request.url or "")
        base = f"{url.scheme}://{url.netloc}{url.path}"
        query = {key: values[0] for key, values in parse_qs(url.query).items()}
        form = {}
        if request.body:
            body = request.body.decode() if isinstance(request.body, bytes) else request.body
            form = {key: values[0] for key, values in parse_qs(body).items()}
        operation, handler = self._route(request.method or "", base, form)
        self.calls[operation] += 1
        failures = self._failures.get(operation)
        if failures:
            outcome = failures.pop(0)
            if outcome == "network":
                raise requests.ConnectionError("fake network failure")
            if outcome == "invalid_grant":
                return _answer(request, 400, {"error": "invalid_grant"})
            if outcome == "rate_limit":
                error = {"code": 403, "errors": [{"reason": "rateLimitExceeded"}]}
                return _answer(request, 403, {"error": error})
            status = int(outcome)
            return _answer(request, status, {"error": {"code": status, "message": "fake"}})
        status, answer = handler(base, query, form, request.headers.get("Authorization", ""))
        return _answer(request, status, answer)

    def _route(self, method: str, base: str, form: dict[str, str]) -> tuple[str, Any]:
        if method == "POST" and base == TOKEN_URL:
            if form.get("grant_type") == "refresh_token":
                return "refresh", self._on_refresh
            return "token", self._on_token
        if method == "POST" and base == REVOKE_URL:
            return "revoke", self._on_revoke
        if method == "GET" and base.startswith(GMAIL_URL):
            path = base[len(GMAIL_URL) :]
            if path == "/profile":
                return "profile", self._on_profile
            if path == "/messages":
                return "list", self._on_list
            if re.fullmatch(r"/messages/[^/]+/attachments/[^/]+", path):
                return "attachment", self._on_attachment
            if re.fullmatch(r"/messages/[^/]+", path):
                return "get", self._on_get
        raise AssertionError(f"the fake Google does not know {method} {base}")

    # OAuth

    def _client_ok(self, form: dict[str, str]) -> bool:
        return form.get("client_id") == CLIENT_ID and form.get("client_secret") == CLIENT_SECRET

    def _new_access(self, email: str) -> str:
        token = f"ya29.access-{next(self._ids)}"
        self._access[token] = email
        return token

    def _on_token(self, _: str, __: dict, form: dict[str, str], ___: str) -> tuple[int, dict]:
        if not self._client_ok(form):
            return 401, {"error": "invalid_client"}
        grant = self._codes.pop(form.get("code", ""), None)
        if (
            grant is None
            or form.get("grant_type") != "authorization_code"
            or form.get("redirect_uri") != REDIRECT_URI
            or _challenge(form.get("code_verifier", "")) != grant.challenge
        ):
            return 400, {"error": "invalid_grant"}
        answer: dict[str, Any] = {
            "access_token": self._new_access(grant.email),
            "expires_in": 3599,
            "scope": self.scope,
            "token_type": "Bearer",
            "id_token": "fake.id.token",
        }
        if self.give_refresh_token:
            answer["refresh_token"] = self.grant(grant.email)
        return 200, answer

    def _on_refresh(self, _: str, __: dict, form: dict[str, str], ___: str) -> tuple[int, dict]:
        if not self._client_ok(form):
            return 401, {"error": "invalid_client"}
        email = self._refresh.get(form.get("refresh_token", ""))
        if email is None:
            return 400, {"error": "invalid_grant", "error_description": "Token has been revoked."}
        return 200, {
            "access_token": self._new_access(email),
            "expires_in": 3599,
            "scope": self.scope,
            "token_type": "Bearer",
        }

    def _on_revoke(self, _: str, __: dict, form: dict[str, str], ___: str) -> tuple[int, dict]:
        token = form.get("token", "")
        if self._refresh.pop(token, None) is None and self._access.pop(token, None) is None:
            return 400, {"error": "invalid_token"}
        self.revoked.append(token)
        return 200, {}

    # Gmail

    def _account(self, authorization: str) -> str | None:
        return self._access.get(authorization.removeprefix("Bearer "))

    def _on_profile(self, _: str, __: dict, ___: dict, auth: str) -> tuple[int, dict]:
        email = self._account(auth)
        if email is None:
            return 401, _unauthenticated()
        return 200, {"emailAddress": email, "messagesTotal": len(self.mail.get(email, []))}

    def _on_list(self, _: str, query: dict[str, str], __: dict, auth: str) -> tuple[int, dict]:
        email = self._account(auth)
        if email is None:
            return 401, _unauthenticated()
        self.queries.append(query.get("q", ""))
        after = re.search(r"\bafter:(\d+)", query.get("q", ""))
        newest_first = [
            message
            for message in reversed(self.mail.get(email, []))
            if not after or message.received.timestamp() > int(after.group(1))
        ]
        start = int(query.get("pageToken", "0"))
        size = min(int(query.get("maxResults", "100")), self.page_size_cap)
        page = newest_first[start : start + size]
        answer: dict[str, Any] = {"resultSizeEstimate": len(newest_first)}
        if page:
            answer["messages"] = [{"id": message.id, "threadId": message.id} for message in page]
        if start + size < len(newest_first):
            answer["nextPageToken"] = str(start + size)
        return 200, answer

    def _find(self, email: str, message_id: str) -> FakeMessage | None:
        return next((m for m in self.mail.get(email, []) if m.id == message_id), None)

    def _on_get(self, base: str, _: dict, __: dict, auth: str) -> tuple[int, dict]:
        email = self._account(auth)
        if email is None:
            return 401, _unauthenticated()
        message = self._find(email, base.rsplit("/", 1)[-1])
        if message is None:
            return 404, {"error": {"code": 404, "message": "Not Found"}}
        parts = [{"partId": "0", "mimeType": "text/plain", "filename": "", "body": {"size": 5}}]
        for number, attachment in enumerate(message.attachments, 1):
            body: dict[str, Any] = {"size": attachment.size or len(attachment.data)}
            if attachment.inline:
                body["data"] = _b64(attachment.data)
            else:
                body["attachmentId"] = f"att{number}"
            parts.append(
                {
                    "partId": str(number),
                    "mimeType": attachment.mime_type,
                    "filename": attachment.filename,
                    "body": body,
                }
            )
        return 200, {
            "id": message.id,
            "threadId": message.id,
            "internalDate": str(int(message.received.timestamp() * 1000)),
            "payload": {
                "mimeType": "multipart/mixed",
                "headers": [
                    {"name": "From", "value": message.sender},
                    {"name": "Subject", "value": message.subject},
                ],
                "parts": parts,
            },
        }

    def _on_attachment(self, base: str, _: dict, __: dict, auth: str) -> tuple[int, dict]:
        email = self._account(auth)
        if email is None:
            return 401, _unauthenticated()
        *_, message_id, _segment, attachment_id = base.rsplit("/", 3)
        message = self._find(email, message_id)
        number = int(attachment_id.removeprefix("att")) if attachment_id.startswith("att") else 0
        if message is None or not 0 < number <= len(message.attachments):
            return 404, {"error": {"code": 404, "message": "Not Found"}}
        data = message.attachments[number - 1].data
        return 200, {"size": len(data), "data": _b64(data)}


def _b64(data: bytes) -> str:
    return urlsafe_b64encode(data).decode().rstrip("=")


def _challenge(verifier: str) -> str:
    return urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def _unauthenticated() -> dict:
    return {"error": {"code": 401, "status": "UNAUTHENTICATED"}}


def _answer(request: requests.PreparedRequest, status: int, body: dict) -> requests.Response:
    response = requests.Response()
    response.status_code = status
    response._content = json.dumps(body).encode()  # a response built by hand
    response.headers["Content-Type"] = "application/json"
    response.url = request.url or ""
    response.request = request
    response.encoding = "utf-8"
    return response


def make_google(fake: FakeGoogle) -> Google:
    return Google(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, fake.session())


def mail_settings(base: Settings, **changes: object) -> Settings:
    """`base` with email import configured for the fake Google."""
    return Settings.model_validate(
        {
            **base.model_dump(),
            "database_url": base.database_url.get_secret_value(),
            "redis_url": base.redis_url.get_secret_value(),
            "rabbitmq_url": base.rabbitmq_url.get_secret_value(),
            "google_client_id": CLIENT_ID,
            "google_client_secret": CLIENT_SECRET,
            "google_redirect_uri": REDIRECT_URI,
            "mailbox_key": KEY_B64,
            **changes,
        }
    )


def token_box() -> TokenBox:
    return TokenBox(KEY)


def make_mailbox(
    db: Session,
    organization_id: UUID,
    connected_by: UUID,
    *,
    google: FakeGoogle | None = None,
    box: TokenBox | None = None,
    email: str | None = None,
    status: str = "active",
    refresh_token: str | None = None,
    since: datetime | None = None,
    **fields: Any,
) -> Mailbox:
    """A committed connector. Running ones (active, paused) get a sealed refresh token: the
    given one, else one the fake Google accepts when `google` is given, else SENTINEL."""
    email = email or f"box-{next(_mailbox_numbers)}@gmail.com"
    mailbox = Mailbox(
        organization_id=organization_id,
        email=email,
        status=status,
        since=since or datetime.now(UTC) - timedelta(days=7),
        connected_by=connected_by,
        **fields,
    )
    if status in RUNNING:
        if refresh_token is None:
            refresh_token = google.grant(email) if google else SENTINEL
        elif google:
            google.accept(refresh_token, email)
        # The token needs the ID, and the row needs a token: the ID is made here.
        mailbox.id = db.scalar(_new_id)
        mailbox.token_ciphertext, mailbox.key_version = (box or token_box()).seal(
            refresh_token, mailbox.id
        )
    db.add(mailbox)
    db.commit()
    return mailbox


_mailbox_numbers = itertools.count(1)
_new_id = text("SELECT uuidv7()")
