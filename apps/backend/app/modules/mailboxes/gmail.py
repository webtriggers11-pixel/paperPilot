"""Google sign-in and the Gmail REST calls PaperPilot needs, over plain `requests` (ADR-0021).

Blocking code: the API calls it in a thread, the mail worker directly. The session is injectable,
so tests mount a fake Google on it (tests/modules/google_fake.py) and nothing reaches Google.

Every exception carries fixed text and at most an HTTP status: never Google's answer, a token,
a code or an address, so it can be logged by type and status without leaking anything.
"""

import hashlib
import secrets
from base64 import urlsafe_b64decode, urlsafe_b64encode
from dataclasses import dataclass, field
from typing import Any, Self
from urllib.parse import quote, urlencode

import requests

from app.core.config import Settings, mailboxes_configured

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 - a URL, not a password
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GMAIL_URL = "https://gmail.googleapis.com/gmail/v1/users/me"
GMAIL_READONLY = "https://www.googleapis.com/auth/gmail.readonly"
SCOPES = f"openid email {GMAIL_READONLY}"
# (connect, read) seconds.
TIMEOUT = (5, 30)
PAGE_SIZE = 500
MAX_PAGES = 20
# A 403 with one of these reasons is a rate limit: try again later.
RATE_LIMITED = frozenset({"rateLimitExceeded", "userRateLimitExceeded"})


class GoogleError(Exception):
    """Google refused a request (a 4xx). The base of the other two: catch them first."""

    def __init__(self, status: int | None = None) -> None:
        self.status = status
        super().__init__(self.describe())

    def describe(self) -> str:
        return f"Google refused a request (HTTP {self.status})."


class GoogleUnavailable(GoogleError):
    """429, 5xx, a 403 rate limit, a network error or an answer that cannot be read: try later."""

    def describe(self) -> str:
        return "Google did not answer."


class GoogleRefused(GoogleError):
    """`invalid_grant` at the token endpoint, or a 401 from Gmail: sign in with Google again."""

    def describe(self) -> str:
        return "Google no longer accepts this sign-in."


@dataclass(frozen=True)
class Tokens:
    """What the token endpoint gave for a sign-in. The tokens never appear in a repr."""

    access_token: str = field(repr=False)
    refresh_token: str | None = field(repr=False)
    scopes: frozenset[str]

    @property
    def can_read_mail(self) -> bool:
        return GMAIL_READONLY in self.scopes


def new_state() -> str:
    """A single-use, unguessable `state` for one sign-in."""
    return secrets.token_urlsafe(32)


def new_verifier() -> str:
    """A PKCE code verifier: 86 characters, within RFC 7636's 43 to 128."""
    return secrets.token_urlsafe(64)


def code_challenge(verifier: str) -> str:
    """The S256 challenge of a verifier: base64url of its SHA-256, without padding."""
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def decode_data(data: str) -> bytes:
    """Gmail's base64url `data` (of an attachment or an inline body part).

    Raises ValueError with fixed text when it is not base64url.
    """
    try:
        return urlsafe_b64decode(data + "=" * (-len(data) % 4))
    except (ValueError, TypeError):
        raise ValueError("The attachment is not valid base64url.") from None


class UnreadableAttachment(GoogleError):
    """Gmail answered, but without attachment data that can be decoded: that PDF is skipped."""

    def __str__(self) -> str:
        return "Gmail sent an attachment that cannot be read."


class Listing(list[str]):
    """Message IDs, newest first. `complete` is False when the pages ran out before the matches:
    the oldest matches are then not in it (BUG-010)."""

    complete: bool = True


class Google:
    def __init__(
        self,
        client_id: str,
        client_secret: str,
        redirect_uri: str,
        session: requests.Session | None = None,
    ) -> None:
        self.client_id = client_id
        self._client_secret = client_secret
        self.redirect_uri = redirect_uri
        self._session = session or requests.Session()

    @classmethod
    def from_settings(
        cls, settings: Settings, session: requests.Session | None = None
    ) -> Self | None:
        """None when email import is not configured."""
        client_id, secret = settings.google_client_id, settings.google_client_secret
        redirect_uri = settings.google_redirect_uri
        if not (mailboxes_configured(settings) and client_id and secret and redirect_uri):
            return None
        return cls(client_id, secret.get_secret_value(), redirect_uri, session)

    def __repr__(self) -> str:
        return f"Google(client_id={self.client_id})"

    # Sign-in

    def authorize_url(self, state: str, verifier: str) -> str:
        """Google's consent page for read-only Gmail access with a lasting refresh token."""
        query = {
            "response_type": "code",
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "scope": SCOPES,
            # A refresh token, and asked for again on every connect so one is always given.
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "false",
            "state": state,
            "code_challenge": code_challenge(verifier),
            "code_challenge_method": "S256",
        }
        return f"{AUTHORIZE_URL}?{urlencode(query)}"

    def exchange(self, code: str, verifier: str) -> Tokens:
        answer = self._token(
            {
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": verifier,
                "redirect_uri": self.redirect_uri,
            }
        )
        refresh = answer.get("refresh_token")
        return Tokens(
            access_token=self._text(answer, "access_token"),
            refresh_token=refresh if isinstance(refresh, str) and refresh else None,
            scopes=frozenset(str(answer.get("scope") or "").split()),
        )

    def refresh(self, refresh_token: str) -> str:
        """A fresh access token. GoogleRefused (`invalid_grant`): revoked or expired."""
        answer = self._token({"grant_type": "refresh_token", "refresh_token": refresh_token})
        return self._text(answer, "access_token")

    def revoke(self, token: str) -> None:
        """Removes PaperPilot's access at Google. Raises on failure; callers go on regardless."""
        self._send("POST", REVOKE_URL, data={"token": token}, token_endpoint=True)

    # Gmail

    def profile(self, access_token: str) -> str:
        """The address of the signed-in mailbox, as Gmail gives it (normalize it before use)."""
        return self._text(self._gmail(access_token, "/profile"), "emailAddress")

    def list_messages(
        self,
        access_token: str,
        query: str,
        *,
        page_size: int = PAGE_SIZE,
        max_pages: int | None = None,
    ) -> Listing:
        """IDs of the messages matching `query`, in Gmail's order (newest first), across pages."""
        ids = Listing()
        page_token: str | None = None
        for _ in range(MAX_PAGES if max_pages is None else max_pages):
            params: dict[str, Any] = {"q": query, "maxResults": page_size}
            if page_token:
                params["pageToken"] = page_token
            answer = self._gmail(access_token, "/messages", params)
            for message in answer.get("messages") or []:
                if isinstance(message, dict) and isinstance(message.get("id"), str):
                    ids.append(message["id"])
            next_token = answer.get("nextPageToken")
            if not isinstance(next_token, str) or not next_token:
                return ids
            page_token = next_token
        ids.complete = False
        return ids

    def message(self, access_token: str, message_id: str) -> dict[str, Any]:
        """One message with its headers and the tree of its parts (`format=full`)."""
        return self._gmail(
            access_token, f"/messages/{quote(message_id, safe='')}", {"format": "full"}
        )

    def attachment(self, access_token: str, message_id: str, attachment_id: str) -> bytes:
        path = f"/messages/{quote(message_id, safe='')}/attachments/{quote(attachment_id, safe='')}"
        data = self._gmail(access_token, path).get("data")
        try:
            if not isinstance(data, str) or not data:
                raise ValueError
            return decode_data(data)
        except ValueError:
            raise UnreadableAttachment from None

    # Transport

    def _token(self, form: dict[str, str]) -> dict[str, Any]:
        form = {**form, "client_id": self.client_id, "client_secret": self._client_secret}
        return self._send("POST", TOKEN_URL, data=form, token_endpoint=True)

    def _gmail(
        self, access_token: str, path: str, params: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {access_token}"}
        return self._send("GET", GMAIL_URL + path, params=params, headers=headers)

    def _send(self, method: str, url: str, *, token_endpoint: bool = False, **kwargs: Any) -> dict:
        try:
            response = self._session.request(
                method, url, timeout=TIMEOUT, allow_redirects=False, **kwargs
            )
        except requests.RequestException:
            # The exception's text may hold the URL or the request: never chained.
            raise GoogleUnavailable from None
        status = response.status_code
        if 200 <= status < 300:
            if not response.content:
                return {}
            try:
                answer = response.json()
            except ValueError:
                raise GoogleUnavailable(status) from None
            if not isinstance(answer, dict):
                raise GoogleUnavailable(status)
            return answer
        raise _failure(status, _body(response), token_endpoint=token_endpoint)

    @staticmethod
    def _text(answer: dict[str, Any], key: str) -> str:
        value = answer.get(key)
        if not isinstance(value, str) or not value:
            raise GoogleUnavailable(200)
        return value


def _body(response: requests.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def _failure(status: int, body: dict[str, Any], *, token_endpoint: bool) -> GoogleError:
    """The class of a failed answer. Only the status and fixed reason codes are looked at."""
    if status == 429 or status >= 500:
        return GoogleUnavailable(status)
    if token_endpoint:
        if body.get("error") == "invalid_grant":
            return GoogleRefused(status)
        return GoogleError(status)
    if status == 401:
        # Gmail turned down an access token that was just issued: the grant is gone.
        return GoogleRefused(status)
    if status == 403:
        error = body.get("error")
        details = error.get("errors") if isinstance(error, dict) else None
        reasons = {item.get("reason") for item in details or [] if isinstance(item, dict)}
        if reasons & RATE_LIMITED:
            return GoogleUnavailable(status)
    return GoogleError(status)
