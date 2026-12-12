"""Gmail refresh tokens at rest: AES-256-GCM under PAPERPILOT_MAILBOX_KEY (AC5, ADR-0021).

A stored token is `nonce (12 random bytes) || ciphertext || tag`, with the connector's ID as
associated data, so a ciphertext copied onto another connector does not open. `key_version` is
the first 8 hex characters of the key's SHA-256: it picks the key to open with, and says nothing
usable about the key.
"""

import hashlib
import os
from typing import Self
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import Settings, decode_key

NONCE_SIZE = 12
TAG_SIZE = 16


class TokenUnreadable(Exception):
    """Neither key opens this token: the connector needs Google sign-in again."""

    def __init__(self) -> None:
        super().__init__("The stored token cannot be decrypted.")


def key_version(key: bytes) -> str:
    return hashlib.sha256(key).hexdigest()[:8]


class TokenBox:
    """Seals and opens tokens with the current key; opens older ones with the previous key."""

    def __init__(self, current: bytes, previous: bytes | None = None) -> None:
        for key in (current, previous):
            if key is not None and len(key) != 32:
                raise ValueError("A mailbox key must be 32 bytes.")
        self.version = key_version(current)
        self._current = AESGCM(current)
        self._keys = {self.version: self._current}
        if previous is not None:
            self._keys.setdefault(key_version(previous), AESGCM(previous))

    @classmethod
    def from_settings(cls, settings: Settings) -> Self | None:
        """None when no key is configured: email import is then off."""
        if settings.mailbox_key is None:
            return None
        previous = settings.mailbox_key_previous
        return cls(
            decode_key(settings.mailbox_key),
            None if previous is None else decode_key(previous),
        )

    def __repr__(self) -> str:
        return f"TokenBox(version={self.version})"

    def seal(self, token: str, mailbox_id: UUID) -> tuple[bytes, str]:
        """(ciphertext, key_version) of a token, for the connector `mailbox_id`."""
        nonce = os.urandom(NONCE_SIZE)
        sealed = self._current.encrypt(nonce, token.encode(), mailbox_id.bytes)
        return nonce + sealed, self.version

    def open(
        self, ciphertext: bytes | None, version: str | None, mailbox_id: UUID
    ) -> tuple[str, bool]:
        """(token, needs_reseal). needs_reseal: it was sealed with the previous key, so the
        caller seals it again with the current one in the same transaction.

        Raises TokenUnreadable when the key is unknown or the ciphertext or ID do not match.
        """
        aead = self._keys.get(version) if version else None
        if aead is None or not ciphertext or len(ciphertext) < NONCE_SIZE + TAG_SIZE:
            raise TokenUnreadable
        try:
            plain = aead.decrypt(ciphertext[:NONCE_SIZE], ciphertext[NONCE_SIZE:], mailbox_id.bytes)
            token = plain.decode()
        except (InvalidTag, UnicodeDecodeError):
            raise TokenUnreadable from None
        return token, version != self.version
