from decimal import Decimal
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from PAPERPILOT_* environment variables.

    The URLs carry credentials, so they are SecretStr and have no defaults:
    a missing value stops the process at startup.
    """

    model_config = SettingsConfigDict(env_prefix="PAPERPILOT_")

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
