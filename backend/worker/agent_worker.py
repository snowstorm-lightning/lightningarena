import logging
import signal
import sys
import threading
import time

from backend.api.admin_agent import _execute_agent_run_background
from backend.core.config import settings
from backend.core.database import SessionLocal
from backend.core.time import utc_now
from backend.models import AgentRun
from backend.services.agent_queue_service import agent_queue_service

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


class AgentWorker:
    def __init__(self):
        self.running = False
        self.heartbeat_thread: threading.Thread | None = None

    def start(self) -> None:
        self.running = True
        signal.signal(signal.SIGINT, self._stop)
        signal.signal(signal.SIGTERM, self._stop)
        agent_queue_service.connect()
        self.heartbeat_thread = threading.Thread(
            target=self._heartbeat_loop,
            name="agent-worker-heartbeat",
            daemon=True,
        )
        self.heartbeat_thread.start()
        logger.info("LightningArena Agent Worker started")
        while self.running:
            try:
                agent_queue_service.mark_alive()
                tasks = agent_queue_service.claim_pending()
                stream_task = agent_queue_service.pop_task(timeout_ms=5000)
                if stream_task:
                    tasks.append(stream_task)
                for message_id, task in tasks:
                    self._process(message_id, task)
            except Exception:
                logger.exception("Agent worker loop failed")
        if self.heartbeat_thread and self.heartbeat_thread.is_alive():
            self.heartbeat_thread.join(timeout=2)
        agent_queue_service.clear_alive()
        agent_queue_service.disconnect()

    def _process(self, message_id: str, task: dict) -> None:
        run_id = str(task.get("run_id") or "")
        user_id = str(task.get("user_id") or "")
        if not run_id or not user_id:
            logger.error("Dropping invalid agent task %s", message_id)
            agent_queue_service.ack(message_id)
            return
        try:
            _execute_agent_run_background(run_id, user_id)
            agent_queue_service.ack(message_id)
            logger.info("Agent run %s completed", run_id)
        except Exception as exc:
            terminal = agent_queue_service.retry_or_dead_letter(message_id, task, str(exc))
            if terminal:
                self._mark_terminal_failure(run_id, str(exc))
            logger.exception("Agent run %s failed in worker; terminal=%s", run_id, terminal)

    def _mark_terminal_failure(self, run_id: str, error: str) -> None:
        db = SessionLocal()
        try:
            run = db.query(AgentRun).filter(AgentRun.id == run_id).first()
            if run and run.status == "running":
                run.status = "failed"
                run.error_message = f"Agent worker exhausted retries: {error[:500]}"
                run.finished_at = utc_now()
                db.commit()
        finally:
            db.close()

    def _heartbeat_loop(self) -> None:
        interval = max(1, settings.AI_AGENT_WORKER_HEARTBEAT_TTL_SECONDS // 3)
        while self.running:
            try:
                agent_queue_service.mark_alive()
            except Exception:
                logger.exception("Failed to refresh Agent Worker heartbeat")
            time.sleep(interval)

    def _stop(self, signum, frame) -> None:
        logger.info("Stopping Agent Worker after signal %s", signum)
        self.running = False


if __name__ == "__main__":
    try:
        AgentWorker().start()
    except KeyboardInterrupt:
        sys.exit(0)
