"""SQLAlchemy models. Import every model module here so Alembic can find it."""

from app.models.analysis import AnalysisFinding, AnalysisRun
from app.models.auth_token import EmailOtp, PasswordResetToken
from app.models.clarification import (
    ClarificationAnswer,
    ClarificationLink,
    ClarificationProposal,
    ClarificationQuestion,
    RequirementApproval,
)
from app.models.embedding import RequirementEmbedding
from app.models.message import Message
from app.models.pair_verdict import PairVerdict
from app.models.project import Project
from app.models.repository import (
    RepoCommit,
    RepoFile,
    RepoPull,
    RepoSnapshot,
    Repository,
    TraceTargetEmbedding,
)
from app.models.requirement import Requirement, RequirementSource, RequirementVersion
from app.models.source import Source
from app.models.task import Task, TaskGroup
from app.models.team_member import TEAM_ROLES, TeamMember
from app.models.test_case import AcceptanceCriterion, AcceptanceCriterionVersion, TestCase, TestCaseVersion
from app.models.trace import TraceLink
from app.models.user import User
from app.models.validation import ValidationFinding
from app.models.voice_audio import VoiceAudio

__all__ = [
    "AcceptanceCriterion",
    "AcceptanceCriterionVersion",
    "AnalysisFinding",
    "AnalysisRun",
    "ClarificationAnswer",
    "ClarificationLink",
    "ClarificationProposal",
    "ClarificationQuestion",
    "EmailOtp",
    "Message",
    "PairVerdict",
    "PasswordResetToken",
    "Project",
    "RepoCommit",
    "RepoFile",
    "RepoPull",
    "RepoSnapshot",
    "Repository",
    "Requirement",
    "RequirementApproval",
    "RequirementEmbedding",
    "RequirementSource",
    "RequirementVersion",
    "Source",
    "TEAM_ROLES",
    "Task",
    "TaskGroup",
    "TeamMember",
    "TestCase",
    "TestCaseVersion",
    "TraceLink",
    "TraceTargetEmbedding",
    "User",
    "ValidationFinding",
    "VoiceAudio",
]
