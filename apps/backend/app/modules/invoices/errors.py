class PermanentError(Exception):
    """Trying again would fail the same way. The message is shown to the client."""


class TemporaryError(Exception):
    """Worth trying again later. The message is shown to the client if every try fails."""
