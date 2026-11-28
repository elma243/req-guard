"""Pair checks after a review action (accept, reject, undo, bulk), run after the response (FastAPI background task).

These actions change only the status, but the status matters to the pair checks: a conflict with an accepted
requirement is a change request, and a rejected one is no longer compared (app/nlp/pair_checks.py). The checks can
load the similarity models, run NLI and call the LLM, which took seconds inside the request, so the action answers
first and the checks follow.

Checks of one project run one at a time in this process, and requirements reviewed meanwhile are checked
together in the next run, so quick actions in a row never compare the same pairs at the same time.
"""

import logging
import threading
from collections import defaultdict
from collections.abc import Iterable

from fastapi import BackgroundTasks
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.orm import Session

from app.ai.llm import LLMClient
from app.core.timing import timed
from app.models import Project
from app.nlp.pair_checks import check_similarity

logger = logging.getLogger(__name__)

_guard = threading.Lock()
_pending: dict[int, set[int]] = defaultdict(set)
_running: dict[int, threading.Lock] = defaultdict(threading.Lock)


def queue_pair_check(
    background: BackgroundTasks, bind: Engine | Connection, project_id: int, requirement_ids: Iterable[int],
    llm: LLMClient | None,
) -> None:  # fmt: skip
    """Check the pairs of these requirements after the response. `bind`: the request session's engine."""
    with _guard:
        _pending[project_id].update(requirement_ids)
    background.add_task(run_pending_pair_checks, bind, project_id, llm)


def pending_pair_checks(project_id: int) -> set[int]:
    with _guard:
        return set(_pending.get(project_id, ()))


def run_pending_pair_checks(bind: Engine | Connection, project_id: int, llm: LLMClient | None) -> None:
    """Run the queued pair checks of a project, if an earlier run did not already take them."""
    with _running[project_id]:
        with _guard:
            ids = _pending.pop(project_id, set())
        if not ids:
            return
        with timed(f"pair check after review project={project_id} ids={sorted(ids)}"):
            with Session(bind=bind, autoflush=False, expire_on_commit=False) as db:
                try:
                    project = db.get(Project, project_id)
                    if project is None:
                        return  # deleted meanwhile
                    reason = check_similarity(db, project, ids, llm)
                    if reason:
                        logger.warning("pair check after review project=%d: %s", project_id, reason)
                    db.commit()
                except Exception:
                    db.rollback()
                    logger.exception("pair check after review project=%d failed", project_id)
