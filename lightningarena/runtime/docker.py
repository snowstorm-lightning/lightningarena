"""Docker SDK lifecycle, bounded output and process status. Never runs programs locally."""

import io
import socket
import tarfile
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import PurePosixPath

import docker

DEFAULT_IMAGE = "lightningarena-judge:latest"
WORKDIR = "/tmp/work"
JUDGE_CONTAINER_LABEL = "lightningarena.judge"
COMMANDS = {
    "python": ("solution.py", "python3 solution.py"),
    "c": ("solution.c", "./solution"),
    "cpp": ("solution.cpp", "./solution"),
    "java": ("Solution.java", "java Solution"),
    "javascript": ("solution.js", "node solution.js"),
    "typescript": ("solution.ts", "node out/solution.js"),
    "golang": ("solution.go", "./solution"),
}
COMPILERS = {
    "c": "gcc solution.c -o solution",
    "cpp": "g++ solution.cpp -o solution",
    "java": "javac Solution.java",
    "typescript": "tsc solution.ts --target es2020 --module commonjs --noImplicitAny false --outDir out",
    "golang": "env GOCACHE=/tmp/go-build HOME=/tmp go build -o solution solution.go",
}


@dataclass(frozen=True)
class ProcessResult:
    exit_code: int
    output: str
    elapsed_ms: int
    truncated: bool = False
    timed_out: bool = False


def archive_files(files: dict[str, bytes]) -> bytes:
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as archive:
        for name, data in files.items():
            path = PurePosixPath(name)
            if not path.parts or path.is_absolute() or ".." in path.parts or str(path) != name:
                raise ValueError("Invalid archive path")
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            entry.mode = 0o644
            archive.addfile(entry, io.BytesIO(data))
    return stream.getvalue()


class DockerSession:
    """A single disposable workspace. Only the trusted controller uses the Docker API."""

    def __init__(
        self, client, image=DEFAULT_IMAGE, *, memory_mb=256, labels=None, output_limit=65536
    ):
        if memory_mb <= 0 or output_limit <= 0:
            raise ValueError("Invalid resource limits")
        self.client = client
        self.image = image
        self.memory_mb = memory_mb
        self.labels = {**(labels or {}), JUDGE_CONTAINER_LABEL: "true"}
        self.output_limit = output_limit
        self.container = None
        self._lock = threading.Lock()
        self._closed = False

    def __enter__(self):
        try:
            with self._lock:
                if self._closed or self.container is not None:
                    raise RuntimeError("Session already used")
                self.container = self.client.containers.create(
                    self.image,
                    ["sleep", "1800"],
                    name=f"lightningarena-judge-{uuid.uuid4().hex}",
                    labels=self.labels,
                    mem_limit=f"{self.memory_mb}m",
                    memswap_limit=f"{self.memory_mb}m",
                    cpu_period=100000,
                    cpu_quota=100000,
                    network_disabled=True,
                    network_mode="none",
                    pids_limit=128,
                    cap_drop=["ALL"],
                    security_opt=["no-new-privileges"],
                    read_only=True,
                    tmpfs={"/tmp": "rw,exec,nosuid,nodev,size=128m,mode=1777"},
                    working_dir="/tmp",
                    user="nobody",
                    init=True,
                )
                self.container.start()
            self._setup(["mkdir", "-p", WORKDIR])
            return self
        except BaseException:
            self.close()
            raise

    def _setup(self, argv):
        code, _ = self.container.exec_run(argv, workdir="/tmp", user="nobody")
        if code != 0:
            raise RuntimeError("Workspace setup failed")

    def populate(self, files: dict[str, bytes], *, workdir=WORKDIR):
        """Populate a fresh directory from a trusted snapshot."""
        if workdir != WORKDIR:
            self._setup(["mkdir", workdir])
        # Docker's archive API rejects even writable tmpfs on a read-only root.
        # Stream a controller-built tar to the unprivileged process instead.
        api = self.client.api
        handle = api.exec_create(
            self.container.id, ["tar", "-xf", "-"], stdin=True, user="nobody", workdir=workdir
        )["Id"]
        with api.exec_start(handle, socket=True) as stream:
            sock = getattr(stream, "_sock", stream)
            sock.settimeout(10)
            sock.sendall(archive_files(files))
            sock.shutdown(socket.SHUT_WR)
            while sock.recv(8192):
                pass
        if api.exec_inspect(handle)["ExitCode"] != 0:
            raise RuntimeError("Workspace copy failed")

    def run(self, argv: list[str], timeout_ms: int, *, workdir=WORKDIR) -> ProcessResult:
        if timeout_ms <= 0:
            raise ValueError("Invalid timeout")
        container = self.container
        api = self.client.api
        handle = api.exec_create(
            container.id,
            ["timeout", "-k", "0.25", f"{timeout_ms / 1000:g}s", *argv],
            user="nobody",
            workdir=workdir,
        )["Id"]
        start = time.monotonic()
        expired = threading.Event()

        def stop():
            expired.set()
            self.close()

        timer = threading.Timer(timeout_ms / 1000 + 2, stop)
        timer.start()
        data = bytearray()
        truncated = False
        try:
            stream = api.exec_start(handle, stream=True)
            try:
                for chunk in stream:
                    remaining = self.output_limit - len(data)
                    data.extend(chunk[:remaining])
                    if len(chunk) > remaining:
                        truncated = True
                        self.close()
                        break
            finally:
                stream.close()
            status = -1 if truncated else api.exec_inspect(handle)["ExitCode"]
            if status is None:
                raise RuntimeError("Missing process status")
        except Exception:
            if not expired.is_set():
                raise
            status = -1
        finally:
            timer.cancel()
            timer.join()
        elapsed = round(1000 * (time.monotonic() - start))
        return ProcessResult(
            status,
            data.decode(errors="replace"),
            elapsed,
            truncated,
            expired.is_set() or status == 124 or (status == 137 and elapsed >= timeout_ms),
        )

    def close(self):
        with self._lock:
            self._closed = True
            if self.container is not None:
                try:
                    self.container.remove(force=True)
                except docker.errors.NotFound:
                    pass
                self.container = None

    def __exit__(self, *_):
        self.close()


def execute_program(session: DockerSession, code: str, language: str, stdin: str, timeout_ms: int):
    filename, command = COMMANDS[language]
    session.populate({filename: code.encode(), "input.txt": stdin.encode()})
    if compiler := COMPILERS.get(language):
        build = session.run(compiler.split(), 5000)
        if build.exit_code or build.truncated or build.timed_out:
            detail = "Compilation timed out" if build.timed_out else build.output
            return {
                "status": "ce",
                "output": build.output,
                "error_message": f"Compilation error:\n{detail}",
                "execute_time": build.elapsed_ms,
                "memory_used": None,
            }
    result = session.run(["sh", "-c", f"exec {command} < input.txt"], timeout_ms)
    if result.timed_out:
        status, message = "tle", f"Time limit exceeded ({timeout_ms}ms)"
    elif result.truncated:
        status, message = "re", "Output limit exceeded"
    elif result.exit_code == 0:
        status, message = "ac", None
    elif result.exit_code == 137:
        status, message = "mle", "Memory limit exceeded"
    else:
        status, message = "re", f"Runtime error (exit code {result.exit_code})"
    return {
        "status": status,
        "output": result.output,
        "error_message": message,
        "execute_time": result.elapsed_ms,
        "memory_used": None,
    }
