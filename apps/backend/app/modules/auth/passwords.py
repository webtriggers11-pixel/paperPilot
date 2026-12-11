import asyncio

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

_hasher = PasswordHasher()
# Checked when the email is unknown, so both cases take the same time.
_NO_USER = _hasher.hash("no user has this password")


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hasher.hash, password)


async def verify_password(password: str, stored_hash: str | None) -> bool:
    matches = await asyncio.to_thread(_matches, password, stored_hash or _NO_USER)
    return matches and stored_hash is not None


def _matches(password: str, stored_hash: str) -> bool:
    try:
        return _hasher.verify(stored_hash, password)
    except VerifyMismatchError:
        return False
