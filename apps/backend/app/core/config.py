import binascii
from base64 import b64decode
from decimal import Decimal
from pathlib import Path

from pydantic import Field, SecretStr, ValidationInfo, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

KEY_INVALID = "PAPERPILOT_MAILBOX_KEY must be 32 random bytes in base64."
PREVIOUS_KEY_INVALID = "PAPERPILOT_MAILBOX_KEY_PREVIOUS must be 32 random bytes in base64."


class InvalidMailboxKey(Exception):
    """A mailbox key that is not 32 bytes of base64. Stops startup.

    Deliberately not a ValueError: pydantic would turn that into a ValidationError, whose
    `errors()` repeat the raw input (the key) even when the field is a SecretStr. This one
    passes through Settings() as it is, carrying only its fixed message.
    """


def decode_key(value: SecretStr, message: str = KEY_INVALID) -> bytes:
    """The 32 bytes of a mailbox key. The error never contains the key."""
    try:
        key = b64decode(value.get_secret_value(), validate=True)
    except (binascii.Error, ValueError):
        raise InvalidMailboxKey(message) from None
    if len(key) != 32:
        raise InvalidMailboxKey(message)
    return key


class Settings(BaseSettings):
    """Runtime configuration, read from PAPERPILOT_* environment variables.

    The URLs carry credentials, so they are SecretStr and have no defaults:
    a missing value stops the process at startup.
    """

    # Errors name the field but never repeat the value: some values are secrets.
    model_config = SettingsConfigDict(env_prefix="PAPERPILOT_", hide_input_in_errors=True)

    database_url: SecretStr
    redis_url: SecretStr
    rabbitmq_url: SecretStr
    # Sites whose pages may send changes to the API, e.g. ["https://app.example.com"].
    allowed_origins: list[str]
    # Off only for local use over plain HTTP.
    cookie_secure: bool = True
    # Shared by the API and the workers.
    storage_dir: Path = Path("/data/invoices")
    # Without a key, invoices end as failed with "AI extraction is not configured."
    gemini_api_key: SecretStr | None = None
    # Reads every invoice first (ADR-0020); empty means gemini_model reads every invoice.
    gemini_first_model: str = "gemini-3.1-flash-lite"
    gemini_first_thinking_level: str = "minimal"
    # US dollars per million tokens for the first model (Google's list, 2026-12-12).
    ai_first_price_input_per_million: Decimal = Decimal("0.25")
    ai_first_price_output_per_million: Decimal = Decimal("1.50")
    # The careful model: reads again when the first reading fails a check or is unusable.
    gemini_model: str = "gemini-4-hydrogen"
    # minimal, low, medium, high or xhigh. Thinking is billed as output; low read the
    # sample invoices as well as the default with no thinking tokens.
    gemini_thinking_level: str = "low"
    # US dollars per million tokens for the careful model; thinking is billed as output.
    # gemini-3.6-flash costs $0.75/$3.75 until 2026-12-31 and $1.50/$7.50 from 2027-01-01:
    # the higher pair is the default, so costs are never understated.
    ai_price_input_per_million: Decimal = Decimal("1.50")
    ai_price_output_per_million: Decimal = Decimal("7.50")
    health_check_timeout_seconds: float = 2.0
    # OCR of scanned pages in the intake worker (ADR-0026): Tesseract languages, joined by +.
    ocr_languages: str = Field("eng", pattern=r"^[a-z_]+(\+[a-z_]+)*$")
    # Stays under a task's 300 s soft limit, so OCR is stopped before the task is.
    ocr_timeout_seconds: int = Field(240, ge=10, le=280)

    # Gmail import (FEAT-004, ADR-0021). Without the Google client and the key it is "not
    # configured": the app and workers start, and connecting answers 503. Empty means unset.
    google_client_id: str | None = None
    # Secrets stay out of the settings' repr, names included.
    google_client_secret: SecretStr | None = Field(None, repr=False)
    # The portal's landing page, registered on the Google OAuth client, e.g.
    # http://localhost:3100/admin/mailboxes/return
    google_redirect_uri: str | None = None
    # Encrypts the stored Gmail tokens: base64 of 32 random bytes (`openssl rand -base64 32`).
    mailbox_key: SecretStr | None = Field(None, repr=False)
    # The key before the last change: older tokens still open and are encrypted again.
    mailbox_key_previous: SecretStr | None = Field(None, repr=False)
    mailbox_check_seconds: int = Field(120, ge=30)
    # Imports per organization and UTC day: every import is a paid read (ADR-0018).
    mailbox_daily_limit: int = Field(500, ge=1)
    # How far back a connector may import.
    mailbox_since_days: int = Field(30, ge=1)

    @field_validator(
        "google_client_id",
        "google_client_secret",
        "google_redirect_uri",
        "mailbox_key",
        "mailbox_key_previous",
        mode="before",
    )
    @classmethod
    def _blank_is_unset(cls, value: object) -> object:
        # Compose passes `${GOOGLE_CLIENT_ID:-}` as an empty string when .env leaves it out.
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("mailbox_key", "mailbox_key_previous")
    @classmethod
    def _key_is_32_bytes(cls, value: SecretStr | None, info: ValidationInfo) -> SecretStr | None:
        if value is not None:
            decode_key(
                value, KEY_INVALID if info.field_name == "mailbox_key" else PREVIOUS_KEY_INVALID
            )
        return value


def mailboxes_configured(settings: Settings) -> bool:
    """True when Gmail import can run: the Google client, its redirect URI and the key are set."""
    return bool(
        settings.google_client_id
        and settings.google_client_secret
        and settings.google_client_secret.get_secret_value()
        and settings.google_redirect_uri
        and settings.mailbox_key
    )
