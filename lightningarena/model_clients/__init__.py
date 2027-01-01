"""Independent model protocol. Never import platform credentials or read a dotenv file."""

import asyncio
import json
from contextlib import nullcontext
from dataclasses import asdict, dataclass
from typing import Protocol
from urllib.parse import urlsplit

import httpx

from lightningarena.artifacts import ArtifactStore, ContentPart
from lightningarena.core import BudgetExceededError, canonical


class ModelError(RuntimeError):
    pass


class TemporaryModelError(ModelError):
    pass


@dataclass(frozen=True)
class Request:
    messages: tuple[dict[str, str], ...]
    max_tokens: int
    temperature: float = 0
    parts: tuple[ContentPart, ...] = ()
    omitted_pairs: int = 0

    def estimate(self):
        # Conservative byte estimate, never reported as measured token usage.
        return len(canonical(self.messages).encode()) + sum(
            part.ref.size if part.ref else len(part.text.encode()) for part in self.parts
        )


@dataclass(frozen=True)
class Response:
    text: str
    model: str | None = None
    finish: str | None = None
    tokens: int | None = None
    policy_version: str | None = None

    def __post_init__(self):
        if not isinstance(self.text, str) or any(
            value is not None and not isinstance(value, str)
            for value in (self.model, self.finish, self.policy_version)
        ):
            raise ValueError("Invalid completion")
        if self.tokens is not None and (
            not isinstance(self.tokens, int) or isinstance(self.tokens, bool) or self.tokens < 0
        ):
            raise ValueError("Invalid token count")


class ModelClient(Protocol):
    model: str
    capabilities: frozenset[str]

    async def generate(self, request: Request) -> Response:
        ...


class MockModelClient:
    model = "mock-v1"
    capabilities = frozenset({"text", "image", "audio", "file", "video"})

    def __init__(self, responses):
        self.responses = tuple(responses)
        self.requests = []

    def reset(self):
        self.requests.clear()

    async def generate(self, request):
        idx = len(self.requests)
        self.requests.append(request)
        if idx >= len(self.responses):
            raise ModelError("responses_exhausted")
        value = self.responses[idx]
        if isinstance(value, Exception):
            raise value
        if isinstance(value, Response):
            return value
        return Response(value if isinstance(value, str) else canonical(value), self.model, "stop")


class OpenAICompatibleClient:
    capabilities = frozenset({"text"})

    def __init__(self, base_url: str, model: str, *, api_key=None, timeout=30, transport=None):
        parts = urlsplit(base_url)
        local = parts.hostname in ("localhost", "127.0.0.1", "::1")
        if (
            not parts.hostname
            or parts.username
            or parts.password
            or parts.query
            or parts.fragment
            or (parts.scheme != "https" and not (local and parts.scheme == "http"))
        ):
            raise ValueError("Use an HTTPS API base or local HTTP endpoint")
        self.url = base_url.rstrip("/") + "/chat/completions"
        self.model = model
        self._key = api_key
        self.timeout = timeout
        self.transport = transport

    async def generate(self, request):
        messages = list(request.messages)
        for part in request.parts:
            if part.kind != "text":
                raise ModelError("unsupported_modality")
            messages.append({"role": "user", "content": part.text})
        headers = {"Authorization": "Bearer " + self._key} if self._key else {}
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": request.temperature,
            "max_tokens": request.max_tokens,
            "stream": False,
        }
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout, transport=self.transport, trust_env=False
            ) as client:
                res = await client.post(self.url, headers=headers, json=payload)
            if res.status_code in (408, 429) or res.status_code >= 500:
                raise TemporaryModelError("service_unavailable")
            res.raise_for_status()
            body = res.json()
            item = body["choices"][0]
            text = item["message"]["content"]
            count = (body.get("usage") or {}).get("total_tokens")
            return Response(text, body.get("model"), item.get("finish_reason"), count)
        except httpx.TransportError:
            raise TemporaryModelError("transport") from None
        except (httpx.HTTPStatusError, ValueError, KeyError, IndexError, TypeError, AttributeError):
            raise ModelError("invalid_completion") from None


class MeteredClient:
    """One meter per attempt, including failed requests. Retries are explicit here."""

    def __init__(self, client, budget, emit, *, store: ArtifactStore | None = None, limiter=None):
        self.client = client
        self.budget = budget
        self.emit = emit
        self.store = store
        self.limiter = limiter
        self.calls = self.measured = self.missing = self.estimated = 0

    def _authorize(self, request):
        for part in request.parts:
            if part.kind not in self.client.capabilities:
                raise ModelError("unsupported_modality")
            if part.ref:
                if self.store is None:
                    raise ModelError("artifact_unavailable")
                try:
                    self.store.read(part.ref, "model")
                except (ValueError, OSError):
                    raise ModelError("artifact_unavailable") from None

    async def generate(self, request, retries=1):
        self._authorize(request)
        reserve = request.estimate() + request.max_tokens
        for attempt in range(retries + 1):
            if self.calls >= self.budget.calls:
                raise BudgetExceededError("calls")
            if self.measured + self.estimated + reserve > self.budget.tokens:
                raise BudgetExceededError("tokens")
            async with self.limiter or nullcontext():
                self.calls += 1
                response = None
                self.emit(
                    "model_request", call_id=self.calls, request=asdict(request), reserved=reserve
                )
                try:
                    response = await self.client.generate(request)
                except (TemporaryModelError, TimeoutError, ConnectionError):
                    if attempt == retries:
                        raise ModelError("model_unavailable") from None
                except asyncio.CancelledError:
                    raise
                except Exception:
                    raise ModelError("model_error") from None
                finally:
                    count = response.tokens if response else None
                    if count is None:
                        self.missing += 1
                        self.estimated += reserve
                    else:
                        self.measured += count
                    self.emit(
                        "model_result",
                        call_id=self.calls,
                        tokens=count,
                        model=response.model if response else None,
                        policy_version=getattr(response, "policy_version", None),
                        finish=response.finish if response else None,
                        received=response is not None,
                    )
            if response is not None:
                if self.measured + self.estimated > self.budget.tokens:
                    raise BudgetExceededError("tokens")
                return response
            await asyncio.sleep(0.05 * (2**attempt))
