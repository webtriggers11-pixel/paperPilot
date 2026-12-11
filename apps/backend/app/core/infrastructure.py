"""Connections to PostgreSQL, Redis and RabbitMQ, shared by every module."""

import asyncio
from collections.abc import Awaitable, Callable

import aio_pika
from aio_pika.abc import AbstractRobustConnection
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import Settings

type Check = Callable[[], Awaitable[None]]


class Infrastructure:
    """Connects lazily, so the API can start (and report not-ready) while a service is down."""

    def __init__(self, settings: Settings) -> None:
        self.database = create_async_engine(
            settings.database_url.get_secret_value(), pool_pre_ping=True
        )
        self.sessions = async_sessionmaker(self.database, expire_on_commit=False)
        self.redis = Redis.from_url(settings.redis_url.get_secret_value())
        self._rabbitmq_url = settings.rabbitmq_url.get_secret_value()
        self._rabbitmq: AbstractRobustConnection | None = None
        self._rabbitmq_lock = asyncio.Lock()

    async def rabbitmq(self) -> AbstractRobustConnection:
        async with self._rabbitmq_lock:
            if self._rabbitmq is None:
                # A plain connection that the broker drops still says it is open;
                # a robust one reconnects by itself.
                self._rabbitmq = await aio_pika.connect_robust(
                    self._rabbitmq_url, reconnect_interval=2
                )
            return self._rabbitmq

    def checks(self) -> dict[str, Check]:
        return {
            "database": self._check_database,
            "redis": self._check_redis,
            "rabbitmq": self._check_rabbitmq,
        }

    async def close(self) -> None:
        if self._rabbitmq is not None:
            await self._rabbitmq.close()
        await self.redis.aclose()
        await self.database.dispose()

    async def _check_database(self) -> None:
        async with self.database.connect() as connection:
            await connection.execute(text("SELECT 1"))

    async def _check_redis(self) -> None:
        await self.redis.ping()

    async def _check_rabbitmq(self) -> None:
        # Opening a channel is a round trip to the broker.
        connection = await self.rabbitmq()
        async with connection.channel():
            pass
