from dataclasses import replace
from io import BytesIO

import pytest

from lightningarena.artifacts import ArtifactStore, ContentPart


def test_local_artifacts(tmp_path):
    store = ArtifactStore(tmp_path)
    ref = store.put(
        BytesIO(b"sample"), "sample.bin", "application/octet-stream", allow={"workspace"}
    )
    assert store.read(ref, "workspace") == b"sample"
    for purpose in ("model", "evaluation", "export"):
        with pytest.raises(PermissionError):
            store.read(ref, purpose)
    with pytest.raises(PermissionError):
        store.read(replace(ref, name="other"), "workspace")
    with pytest.raises(ValueError):
        ContentPart("audio", ref=ref)
    with pytest.raises(ValueError):
        store.put(BytesIO(b""), "x", "text/plain", allow={"evaluation", "model"})
    (tmp_path / ref.id / "data").write_bytes(b"broken")
    with pytest.raises(ValueError):
        store.read(ref, "workspace")
