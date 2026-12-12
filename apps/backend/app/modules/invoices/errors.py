from dataclasses import dataclass


@dataclass(frozen=True)
class Spent:
    """What one answer from the AI service cost, kept even when the answer is of no use."""

    model: str
    input_tokens: int | None
    output_tokens: int | None


class PermanentError(Exception):
    """Trying again would fail the same way. The message is shown to the client."""

    def __init__(self, message: str, spent: Spent | None = None) -> None:
        super().__init__(message)
        self.spent = spent


class TemporaryError(Exception):
    """Worth trying again later. The message is shown to the client if every try fails."""
