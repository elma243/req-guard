"""Jira issues ReqGuard created for tasks ("Push to Jira") are the team's work, not client messages.

When the Jira source imports the same Jira project, these issues must not come back as messages and requirements
(a loop). New issues carry the REQGUARD_LABEL label (app/connectors/jira.py); issues pushed earlier, or created
without the label, are recognised by the key stored on the task. Every Jira message (issue, comment, attachment)
has the issue key as its channel.
"""

from sqlalchemy import ColumnElement, and_, not_, select
from sqlalchemy.orm import Session

from app.connectors.jira import SOURCE as JIRA_SOURCE
from app.models import Message
from app.models.task import Task


def _pushed_keys_query(project_id: int):
    return select(Task.jira_issue_key).where(Task.project_id == project_id, Task.jira_issue_key.is_not(None))


def pushed_task_keys(db: Session, project_id: int) -> set[str]:
    """Keys of the Jira issues pushed for this project's tasks."""
    return {key for key in db.scalars(_pushed_keys_query(project_id)) if key}


def not_pushed_task_message(project_id: int) -> ColumnElement[bool]:
    """Condition on Message: not imported from an issue pushed for one of this project's tasks."""
    return not_(and_(Message.source == JIRA_SOURCE, Message.channel.in_(_pushed_keys_query(project_id))))
