"""Own blocking SDK work until it has stopped, including during cancellation."""

import asyncio
import uuid

import docker

from lightningarena.core import InfrastructureError
from lightningarena.runtime.docker import DEFAULT_IMAGE, DockerSession


class Runtime:
    """One runtime per environment or evaluation. No sharing of mutable container state."""

    def __init__(self, image=DEFAULT_IMAGE, *, role="work", limiter=None, episode_id=None):
        self.image = image
        self.role = role
        self.limiter = limiter
        self.episode_id = episode_id or uuid.uuid4().hex
        self.client = None
        self.session = None
        self.ids = []
        self.cleanup_failed = False

    async def _blocking(self, fn, *args, **kwargs):
        job = asyncio.create_task(asyncio.to_thread(fn, *args, **kwargs))
        try:
            return await asyncio.shield(job)
        except asyncio.CancelledError:
            try:
                if self.session:
                    await asyncio.to_thread(self.session.close)
            finally:
                await asyncio.gather(job, return_exceptions=True)
                await self.close()
            raise
        except Exception as exc:
            raise InfrastructureError("Docker operation failed") from exc

    async def connect(self):
        def resolve():
            self.client = docker.from_env(timeout=15)
            self.image = self.client.images.get(self.image).id

        if self.client is None:
            await self._blocking(resolve)
        return self.image

    async def start(self):
        if self.session is not None:
            raise RuntimeError("Container already active")
        await self.connect()
        if self.limiter:
            await self.limiter.acquire()
        self.session = DockerSession(
            self.client,
            self.image,
            labels={
                "lightningarena.episode": self.episode_id,
                "lightningarena.role": self.role,
            },
        )
        try:
            await self._blocking(self.session.__enter__)
            self.ids.append(self.session.container.id)
        except BaseException:
            await self.stop()
            raise

    async def call(self, fn, *args):
        if self.session is None or self.session.container is None:
            raise InfrastructureError("Container unavailable")
        return await self._blocking(fn, self.session, *args)

    async def stop(self):
        if self.session is None:
            return
        session, self.session = self.session, None
        try:
            await self._blocking(session.close)
        except InfrastructureError:
            self.cleanup_failed = True
            raise
        finally:
            if self.limiter:
                self.limiter.release()

    async def close(self):
        try:
            await self.stop()
        finally:
            if self.client:
                client, self.client = self.client, None
                client.close()

    async def once(self, fn, *args):
        await self.start()
        try:
            return await self.call(fn, *args)
        finally:
            await self.stop()
