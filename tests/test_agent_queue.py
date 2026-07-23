import json

from backend.services.agent_queue_service import AgentQueueService


class FakePipeline:
    def __init__(self, redis):
        self.redis = redis
        self.calls = []

    def xack(self, *args):
        self.calls.append(("xack", args))
        return self

    def xadd(self, *args):
        self.calls.append(("xadd", args))
        return self

    def execute(self):
        for operation, args in self.calls:
            getattr(self.redis, operation)(*args)


class FakeRedis:
    def __init__(self):
        self.groups = []
        self.added = []
        self.acked = []
        self.values = {}
        self.pending = []
        self.claimed = []

    def xgroup_create(self, *args, **kwargs):
        self.groups.append((args, kwargs))

    def xadd(self, stream, fields):
        self.added.append((stream, fields))
        return "1-0"

    def xack(self, stream, group, message_id):
        self.acked.append((stream, group, message_id))

    def pipeline(self, transaction=True):
        return FakePipeline(self)

    def xpending_range(self, *args, **kwargs):
        return list(self.pending)

    def xclaim(self, stream, group, consumer, min_idle_time, message_ids):
        self.claimed.extend(message_ids)
        return [
            (
                message_ids[0],
                {"payload": json.dumps({"run_id": "run-1", "user_id": "user-1"})},
            )
        ]

    def set(self, key, value, ex=None):
        self.values[key] = value

    def delete(self, key):
        self.values.pop(key, None)

    def exists(self, key):
        return int(key in self.values)


def test_agent_queue_pushes_durable_run_identity():
    queue = AgentQueueService()
    queue.redis_client = FakeRedis()

    message_id = queue.push_task("run-1", "user-1")

    assert message_id == "1-0"
    stream, fields = queue.redis_client.added[0]
    assert stream == queue.queue_name
    assert json.loads(fields["payload"]) == {
        "run_id": "run-1",
        "user_id": "user-1",
        "attempt": 0,
    }


def test_agent_queue_does_not_claim_task_from_live_worker(monkeypatch):
    queue = AgentQueueService()
    queue.redis_client = FakeRedis()
    queue.redis_client.pending = [
        {
            "message_id": "1-0",
            "consumer": "live-agent-worker",
            "time_since_delivered": 60000,
        }
    ]
    queue.redis_client.values[queue.heartbeat_key("live-agent-worker")] = "1"
    monkeypatch.setattr(
        "backend.services.agent_queue_service.settings.AI_AGENT_PENDING_IDLE_MS",
        30000,
    )

    assert queue.claim_pending() == []
    assert queue.redis_client.claimed == []


def test_agent_queue_reclaims_stale_task(monkeypatch):
    queue = AgentQueueService()
    queue.redis_client = FakeRedis()
    queue.redis_client.pending = [
        {
            "message_id": "1-0",
            "consumer": "stale-agent-worker",
            "time_since_delivered": 60000,
        }
    ]
    monkeypatch.setattr(
        "backend.services.agent_queue_service.settings.AI_AGENT_PENDING_IDLE_MS",
        30000,
    )

    claimed = queue.claim_pending()

    assert claimed == [("1-0", {"run_id": "run-1", "user_id": "user-1"})]


def test_agent_queue_retries_then_dead_letters(monkeypatch):
    queue = AgentQueueService()
    queue.redis_client = FakeRedis()
    monkeypatch.setattr(
        "backend.services.agent_queue_service.settings.AI_AGENT_TASK_MAX_RETRIES",
        2,
    )

    first_terminal = queue.retry_or_dead_letter(
        "1-0",
        {"run_id": "run-1", "user_id": "user-1", "attempt": 0},
        "temporary",
    )
    second_terminal = queue.retry_or_dead_letter(
        "2-0",
        {"run_id": "run-1", "user_id": "user-1", "attempt": 1},
        "permanent",
    )

    assert first_terminal is False
    assert second_terminal is True
    streams = [stream for stream, _fields in queue.redis_client.added]
    assert queue.queue_name in streams
    assert queue.dead_letter_name in streams
