"""Local immutable artifacts with explicit capabilities. IDs alone grant no access."""

import hashlib
import json
import os
import re
import tempfile
import uuid
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import BinaryIO, Literal

Purpose = Literal["workspace", "model", "evaluation", "export"]
PURPOSES = frozenset({"workspace", "model", "evaluation", "export"})


@dataclass(frozen=True)
class ArtifactRef:
    id: str
    name: str
    media_type: str
    size: int
    sha256: str


@dataclass(frozen=True)
class ContentPart:
    kind: str
    text: str | None = None
    ref: ArtifactRef | None = None

    def __post_init__(self):
        if self.kind == "text" and isinstance(self.text, str) and self.ref is None:
            return
        if (
            self.kind not in {"image", "audio", "video", "file"}
            or self.ref is None
            or self.text is not None
        ):
            raise ValueError("Invalid content part")
        if self.kind != "file" and not self.ref.media_type.startswith(self.kind + "/"):
            raise ValueError("Media type mismatch")


class ArtifactStore:
    def __init__(self, root: Path, max_bytes=16 * 1024 * 1024):
        self.root = Path(root)
        self.max_bytes = max_bytes
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)

    def put(
        self, source: BinaryIO, name: str, media_type: str, *, allow: set[Purpose]
    ) -> ArtifactRef:
        if (
            not re.fullmatch(r"[\w-][\w.-]{0,159}", name)
            or not re.fullmatch(r"[\w.+-]+/[\w.+-]+", media_type)
            or not allow
            or not set(allow) <= PURPOSES
        ):
            raise ValueError("Invalid artifact metadata")
        if "evaluation" in allow and len(allow) > 1:
            raise ValueError("Keep evaluation material separate")
        key = uuid.uuid4().hex
        sha = hashlib.sha256()
        size = 0
        with tempfile.TemporaryDirectory(dir=self.root) as staging:
            with (Path(staging) / "data").open("xb") as out:
                while chunk := source.read(65536):
                    size += len(chunk)
                    if size > self.max_bytes:
                        raise ValueError("Artifact too large")
                    sha.update(chunk)
                    out.write(chunk)
            ref = ArtifactRef(key, name, media_type, size, sha.hexdigest())
            metadata = {"ref": asdict(ref), "allow": sorted(allow)}
            (Path(staging) / "metadata.json").write_text(json.dumps(metadata))
            os.rename(staging, self.root / key)
        return ref

    def open(self, ref: ArtifactRef, purpose: Purpose) -> BinaryIO:
        if not re.fullmatch("[0-9a-f]{32}", ref.id) or purpose not in PURPOSES:
            raise PermissionError("Invalid reference")
        folder = self.root / ref.id
        if any(p.is_symlink() for p in (folder, folder / "metadata.json", folder / "data")):
            raise PermissionError("Artifact links forbidden")
        metadata = json.loads((folder / "metadata.json").read_text())
        if purpose not in metadata["allow"] or metadata["ref"] != asdict(ref):
            raise PermissionError("Not authorized")
        file = (folder / "data").open("rb")
        try:
            if (
                os.fstat(file.fileno()).st_size != ref.size
                or hashlib.file_digest(file, "sha256").hexdigest() != ref.sha256
            ):
                raise ValueError("Artifact integrity check failed")
            file.seek(0)
            return file
        except BaseException:
            file.close()
            raise

    def read(self, ref: ArtifactRef, purpose: Purpose) -> bytes:
        with self.open(ref, purpose) as source:
            return source.read()
