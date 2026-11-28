"""Step timings: one log line per timed request or job, with how long each step took.

    with timed("accept REQ-004"):
        with step("db.load"):
            ...

`step` adds its time to the timing that is running in this context, if any, so library code (e.g. the pair
checks) can mark its steps without knowing who called it. Logged at INFO by the "app.timing" logger.
"""

import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

logger = logging.getLogger("app.timing")


class Timings:
    def __init__(self, name: str):
        self.name = name
        self.started = time.perf_counter()
        self.steps: dict[str, float] = {}

    def add(self, name: str, seconds: float) -> None:
        self.steps[name] = self.steps.get(name, 0.0) + seconds

    @property
    def total(self) -> float:
        return time.perf_counter() - self.started

    def summary(self) -> str:
        parts = " ".join(f"{name}={seconds * 1000:.0f}ms" for name, seconds in self.steps.items())
        return f"{self.name}: total={self.total * 1000:.0f}ms {parts}".rstrip()


_current: ContextVar[Timings | None] = ContextVar("timings", default=None)


@contextmanager
def timed(name: str) -> Iterator[Timings]:
    """Time a request or job; logs the summary at the end, also when it fails."""
    timings = Timings(name)
    token = _current.set(timings)
    try:
        yield timings
    finally:
        _current.reset(token)
        logger.info("%s", timings.summary())


@contextmanager
def step(name: str) -> Iterator[None]:
    started = time.perf_counter()
    try:
        yield
    finally:
        timings = _current.get()
        if timings is not None:
            timings.add(name, time.perf_counter() - started)
