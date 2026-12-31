"""Platform settings and legacy entry points for the SDK Docker runtime."""

import logging
import os
from typing import Any

import docker

from backend.core.config import settings
from lightningarena.runtime.docker import (
    COMMANDS,
    JUDGE_CONTAINER_LABEL,
    DockerSession,
    execute_program,
)

logger = logging.getLogger(__name__)

JUDGE_SUBMISSION_LABEL = "lightningarena.submission_id"
JUDGE_MESSAGE_LABEL = "lightningarena.message_id"


def get_docker_client() -> docker.DockerClient:
    """Get Docker client with platform-aware connection."""
    if os.name == "nt":
        return docker.DockerClient(base_url="tcp://localhost:2375")
    return docker.DockerClient(base_url="unix://var/run/docker.sock")


def cleanup_judge_containers(submission_id: str, message_id: str) -> int:
    """Remove Docker judge containers left behind for one stream task."""
    try:
        client = get_docker_client()
        filters = {
            "label": [
                f"{JUDGE_CONTAINER_LABEL}=true",
                f"{JUDGE_SUBMISSION_LABEL}={submission_id}",
                f"{JUDGE_MESSAGE_LABEL}={message_id}",
            ]
        }
        containers = client.containers.list(all=True, filters=filters)
        removed = 0
        for container in containers:
            try:
                container.remove(force=True)
                removed += 1
            except Exception as exc:
                logger.warning(
                    "Failed to remove leftover judge container %s: %s", container.id, exc
                )
        client.close()
        return removed
    except docker.errors.DockerException as exc:
        logger.warning("Failed to inspect leftover judge containers: %s", exc)
        return 0


class SandboxExecutor:
    """Keep the OJ executor signature and Worker labels, with Docker as the only runtime."""

    def __init__(self):
        self._use_docker = settings.JUDGE_USE_DOCKER
        self._docker_client = None

    @property
    def docker_client(self) -> docker.DockerClient | None:
        if not self._use_docker:
            return None
        if self._docker_client is None:
            try:
                self._docker_client = get_docker_client()
                self._docker_client.ping()
            except docker.errors.DockerException:
                self._docker_client = None
        return self._docker_client

    def execute(
        self,
        code: str,
        language: str,
        input_data: str,
        time_limit: int = 1000,
        memory_limit: int = 256,
    ) -> dict[str, Any]:
        error = "Docker judge unavailable; unsafe local execution is disabled."
        if language not in COMMANDS:
            error = f"Unsupported language: {language}"
        elif self.docker_client is not None:
            try:
                return self._execute_in_docker(
                    code=code,
                    language=language,
                    input_data=input_data,
                    time_limit=time_limit,
                    memory_limit=memory_limit,
                )
            except Exception as exc:
                logger.warning("Judge runtime failure (%s)", type(exc).__name__)
        return {
            "status": "se",
            "output": None,
            "error_message": error,
            "execute_time": 0,
            "memory_used": None,
        }

    def _execute_in_docker(self, code, language, input_data, time_limit, memory_limit):
        labels = {
            JUDGE_SUBMISSION_LABEL: os.getenv("ARENA_JUDGE_SUBMISSION_ID"),
            JUDGE_MESSAGE_LABEL: os.getenv("ARENA_JUDGE_MESSAGE_ID"),
        }
        with DockerSession(
            self.docker_client,
            settings.JUDGE_CONTAINER_IMAGE,
            memory_mb=memory_limit,
            output_limit=settings.JUDGE_MAX_OUTPUT_BYTES,
            labels={key: value for key, value in labels.items() if value},
        ) as session:
            return execute_program(session, code, language, input_data, time_limit)

    def cleanup(self, submission_id: str):
        """Each session already removes its own container."""
