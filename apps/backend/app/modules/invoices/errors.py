from dataclasses import dataclass
from decimal import Decimal

MILLION = Decimal(1_000_000)


@dataclass(frozen=True)
class Spent:
    """What one answer from the AI service cost, kept even when the answer is of no use."""

    model: str
    input_tokens: int | None
    output_tokens: int | None
    # US dollars per million tokens at the time of the answer.
    price_input_per_million: Decimal
    price_output_per_million: Decimal

    @property
    def cost_usd(self) -> Decimal | None:
        if self.input_tokens is None and self.output_tokens is None:
            return None
        return (
            (self.input_tokens or 0) * self.price_input_per_million
            + (self.output_tokens or 0) * self.price_output_per_million
        ) / MILLION


class PermanentError(Exception):
    """Trying again would fail the same way. The message is shown to the client."""

    def __init__(self, message: str, spent: Spent | tuple[Spent, ...] = ()) -> None:
        super().__init__(message)
        # Every answer of this try, first and careful read, billed even though of no use.
        self.spent = (spent,) if isinstance(spent, Spent) else spent


class TemporaryError(Exception):
    """Worth trying again later. The message is shown to the client if every try fails."""

    def __init__(self, message: str, spent: Spent | tuple[Spent, ...] = ()) -> None:
        super().__init__(message)
        # Answers billed before it went wrong; kept even though the job is tried again (BUG-007).
        self.spent = (spent,) if isinstance(spent, Spent) else spent
