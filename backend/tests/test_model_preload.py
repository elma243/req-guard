"""The similarity models are loaded once at startup, in a background thread (the fake models stand in for them)."""

from fastapi.testclient import TestClient

import app.main as main_module
from app.core.config import settings
from app.nlp import nli, preload, similarity


def _record(monkeypatch, fake_models):
    loaded = []
    monkeypatch.setattr(similarity, "get_embedder", lambda: loaded.append("embedder") or fake_models.embedder)
    monkeypatch.setattr(nli, "get_nli", lambda: loaded.append("nli") or fake_models.nli)
    return loaded


def test_preload_loads_both_models_in_a_thread(monkeypatch, fake_models):
    loaded = _record(monkeypatch, fake_models)
    thread = preload.start_preload()
    assert thread is not None and thread.daemon
    thread.join(timeout=5)
    assert loaded == ["embedder", "nli"]


def test_a_model_that_fails_does_not_stop_the_other(monkeypatch, fake_models):
    loaded = []

    def broken():
        raise similarity.ModelUnavailable("no memory")

    monkeypatch.setattr(similarity, "get_embedder", broken)
    monkeypatch.setattr(nli, "get_nli", lambda: loaded.append("nli") or fake_models.nli)
    preload.preload_models()
    assert loaded == ["nli"]


def test_no_preload_when_similarity_is_off(monkeypatch, fake_models):
    loaded = _record(monkeypatch, fake_models)
    monkeypatch.setattr(settings, "similarity_enabled", False)
    assert preload.start_preload() is None
    assert loaded == []


def test_startup_starts_the_preload(monkeypatch):
    monkeypatch.setattr(settings, "auto_sync_enabled", False)
    monkeypatch.setattr(settings, "transcription_worker_enabled", False)
    started = []
    monkeypatch.setattr(main_module, "start_preload", lambda: started.append(True))
    with TestClient(main_module.app):
        assert started == [True]
