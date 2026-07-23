import json
import socket
from typing import Any

import redis

from backend.core.config import settings


class AgentQueueService:
    def __init__(self):
        self.redis_client: redis.Redis | None = None
        self.queue_name = settings.AI_AGENT_STREAM_NAME
        self.group_name = settings.AI_AGENT_CONSUMER_GROUP
        self.dead_letter_name = settings.AI_AGENT_DEAD_LETTER_STREAM
        self.consumer_name = f"{socket.gethostname()}-agent-worker"

    def connect(self) -> None:
        if self.redis_client is None:
            self.redis_client = redis.from_url(settings.REDIS_URL, decode_responses=True)

    def disconnect(self) -> None:
        if self.redis_client is not None:
            self.redis_client.close()
            self.redis_client = None

    def ensure_group(self) -> None:
        self.connect()
        try:
            self.redis_client.xgroup_create(self.queue_name, self.group_name, id="0", mkstream=True)  # type: ignore[union-attr]
        except redis.ResponseError as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    def push_task(self, run_id: str, user_id: str, attempt: int = 0) -> str:
        self.connect()
        self.ensure_group()
        payload = {"run_id": run_id, "user_id": user_id, "attempt": attempt}
        return self.redis_client.xadd(  # type: ignore[union-attr,return-value]
            self.queue_name,
            {"payload": json.dumps(payload)},
        )

    def pop_task(self, timeout_ms: int = 5000) -> tuple[str, dict[str, Any]] | None:
        self.connect()
        self.ensure_group()
        result = self.redis_client.xreadgroup(  # type: ignore[union-attr]
            self.group_name,
            self.consumer_name,
            {self.queue_name: ">"},
            count=1,
            block=timeout_ms,
        )
        if not result:
            return None
        _, messages = result[0]
        message_id, fields = messages[0]
        return str(message_id), json.loads(fields["payload"])

    def claim_pending(self) -> list[tuple[str, dict[str, Any]]]:
        self.connect()
        self.ensure_group()
        try:
            pending = self.redis_client.xpending_range(  # type: ignore[union-attr]
                self.queue_name,
                self.group_name,
                min="-",
                max="+",
                count=10,
            )
        except redis.ResponseError:
            return []
        claimed: list[tuple[str, dict[str, Any]]] = []
        for item in pending:
            if int(item.get("time_since_delivered", 0)) < settings.AI_AGENT_PENDING_IDLE_MS:
                continue
            owner = str(item.get("consumer") or item.get("consumer_name") or "")
            if owner and owner != self.consumer_name and self.is_worker_alive(owner):
                continue
            message_id = str(item["message_id"])
            messages = self.redis_client.xclaim(  # type: ignore[union-attr]
                self.queue_name,
                self.group_name,
                self.consumer_name,
                settings.AI_AGENT_PENDING_IDLE_MS,
                [message_id],
            )
            for claimed_id, fields in messages or []:
                if fields.get("payload"):
                    claimed.append((str(claimed_id), json.loads(fields["payload"])))
        return claimed

    def ack(self, message_id: str) -> None:
        self.connect()
        self.redis_client.xack(self.queue_name, self.group_name, message_id)  # type: ignore[union-attr]

    def retry_or_dead_letter(self, message_id: str, task: dict[str, Any], error: str) -> bool:
        self.connect()
        attempt = int(task.get("attempt", 0)) + 1
        next_task = {**task, "attempt": attempt, "last_error": error[:500]}
        target = (
            self.dead_letter_name
            if attempt >= settings.AI_AGENT_TASK_MAX_RETRIES
            else self.queue_name
        )
        pipeline = self.redis_client.pipeline(transaction=True)  # type: ignore[union-attr]
        pipeline.xack(self.queue_name, self.group_name, message_id)
        pipeline.xadd(target, {"payload": json.dumps(next_task)})
        pipeline.execute()
        return target == self.dead_letter_name

    def heartbeat_key(self, consumer_name: str | None = None) -> str:
        return f"{settings.AI_AGENT_WORKER_HEARTBEAT_KEY}:{consumer_name or self.consumer_name}"

    def is_worker_alive(self, consumer_name: str) -> bool:
        self.connect()
        return bool(self.redis_client.exists(self.heartbeat_key(consumer_name)))  # type: ignore[union-attr]

    def mark_alive(self) -> None:
        self.connect()
        self.redis_client.set(  # type: ignore[union-attr]
            self.heartbeat_key(),
            "1",
            ex=settings.AI_AGENT_WORKER_HEARTBEAT_TTL_SECONDS,
        )

    def clear_alive(self) -> None:
        self.connect()
        self.redis_client.delete(self.heartbeat_key())  # type: ignore[union-attr]


agent_queue_service = AgentQueueService()
