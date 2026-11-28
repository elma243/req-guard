"""Load the embedding and NLI models once at backend startup, in a background thread.

Without this the first request that needs them (an accept's pair check, an extraction, Validate) waits while they
load from disk. Startup does not wait: a request that needs a model meanwhile waits for the same load (LazyModel
holds a lock), it never loads a second copy. Nothing is loaded with SIMILARITY_ENABLED=false.
"""

import logging
import threading

from app.core.config import settings
from app.core.timing import step, timed
from app.nlp import nli, similarity
from app.nlp.similarity import ModelUnavailable

logger = logging.getLogger(__name__)


def preload_models() -> None:
    """Load both models; a model that fails is logged (by LazyModel) and loaded again when a request needs it."""
    with timed("model preload"):
        for name, get in (("embedder", similarity.get_embedder), ("nli", nli.get_nli)):
            try:
                with step(name):
                    get()
            except ModelUnavailable as exc:
                logger.warning("model preload: %s", exc)
            except Exception:
                logger.exception("model preload: the %s failed", name)


def start_preload() -> threading.Thread | None:
    if not settings.similarity_enabled:
        return None
    thread = threading.Thread(target=preload_models, name="model-preload", daemon=True)
    thread.start()
    return thread
