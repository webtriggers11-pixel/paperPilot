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
    health_check_timeout_seconds: float = 2.0
