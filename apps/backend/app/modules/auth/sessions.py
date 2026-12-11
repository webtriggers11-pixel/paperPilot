"""Server-side sessions in Redis (ADR-0007)."""

import json
import secrets
import time
from dataclasses import dataclass
from hashlib import sha256
from typing import Literal
from uuid import UUID

from redis.asyncio import Redis

type Portal = Literal["admin", "client"]

LIFETIME_SECONDS = 12 * 60 * 60


@dataclass(frozen=True)
class Session:
    user_id: UUID
    portal: Portal
    started_at: float


def _key(token: str) -> str:
    # Only the hash is stored: reading Redis does not give usable tokens.
    return f"session:{sha256(token.encode()).hexdigest()}"


def _cutoff_key(subject_id: UUID) -> str:
    return f"session-cutoff:{subject_id}"


async def start(redis: Redis, user_id: UUID, portal: Portal) -> str:
    token = secrets.token_urlsafe(32)
    value = json.dumps({"user_id": str(user_id), "portal": portal, "started_at": time.time()})
    await redis.set(_key(token), value, ex=LIFETIME_SECONDS)
    return token


async def find(redis: Redis, token: str) -> Session | None:
    value = await redis.get(_key(token))
    if value is None:
        return None
    data = json.loads(value)
    return Session(UUID(data["user_id"]), data["portal"], data["started_at"])


async def end(redis: Redis, token: str) -> None:
    await redis.delete(_key(token))


async def end_all(redis: Redis, subject_id: UUID) -> None:
    """Ends every session started so far by a user, or by anyone in an organization.

    Access already stops when either is disabled. This keeps old sessions from
    coming back to life when it is enabled again.
    """
    await redis.set(_cutoff_key(subject_id), time.time(), ex=LIFETIME_SECONDS)


async def was_ended(redis: Redis, session: Session, *subject_ids: UUID) -> bool:
    cutoffs = await redis.mget([_cutoff_key(subject_id) for subject_id in subject_ids])
    return any(cutoff is not None and session.started_at <= float(cutoff) for cutoff in cutoffs)
