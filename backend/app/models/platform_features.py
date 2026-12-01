from __future__ import annotations

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from app.models.base import Base


class SystemAuditTrack(Base):
    __tablename__ = "system_audit_track"

    id = Column(Integer, primary_key=True, index=True)
    actor_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    actor_name = Column(String(200), nullable=True)
    actor_email = Column(String(255), nullable=True)
    actor_role = Column(String(64), nullable=True)
    category = Column(String(64), nullable=False, default="SYSTEM", index=True)
    action = Column(String(120), nullable=False, index=True)
    target_type = Column(String(64), nullable=True)
    target_id = Column(String(64), nullable=True)
    details = Column(Text, nullable=True)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False, index=True)


class TermsPolicy(Base):
    __tablename__ = "terms_policies"

    id = Column(Integer, primary_key=True, index=True)
    audience = Column(String(32), nullable=False, unique=True, index=True)  # "registrar" or "student"
    version = Column(String(32), nullable=False, default="1.0")
    title = Column(String(255), nullable=False)
    content = Column(Text, nullable=False)
    updated_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_by_name = Column(String(200), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class TermsAcceptance(Base):
    __tablename__ = "terms_acceptances"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    audience = Column(String(32), nullable=False, default="student", index=True)  # "registrar" or "student"
    terms_version = Column(String(32), nullable=False, default="1.0")
    issued_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    issued_by_name = Column(String(200), nullable=True)
    accepted = Column(Boolean, nullable=False, default=True)
    accepted_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    user = relationship("User", foreign_keys=[user_id])


class ProjectWork(Base):
    __tablename__ = "project_works"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(300), nullable=False)
    course_code = Column(String(64), nullable=True)
    description = Column(Text, nullable=True)
    instructions = Column(Text, nullable=True)
    academic_year = Column(String(32), nullable=False, default="2025/2026")
    semester = Column(String(64), nullable=False, default="Semester 1")
    deadline = Column(Date, nullable=True)
    school = Column(String(200), nullable=True)
    department = Column(String(200), nullable=True)
    lecturer_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    lecturer_name = Column(String(200), nullable=True)
    status = Column(String(32), nullable=False, default="active")  # active, closed, archived
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    lecturer = relationship("User", foreign_keys=[lecturer_id])
    assigned_students = relationship(
        "ProjectWorkStudent",
        back_populates="project_work",
        cascade="all, delete-orphan",
    )


class ProjectWorkStudent(Base):
    __tablename__ = "project_work_students"

    id = Column(Integer, primary_key=True, index=True)
    project_work_id = Column(Integer, ForeignKey("project_works.id", ondelete="CASCADE"), nullable=False, index=True)
    student_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    student_id_code = Column(String(64), nullable=True, index=True)
    student_email = Column(String(255), nullable=True, index=True)
    student_name = Column(String(200), nullable=True)
    submission_file_name = Column(String(255), nullable=True)
    submission_file_path = Column(String(1024), nullable=True)
    submission_notes = Column(Text, nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    grade = Column(Float, nullable=True)
    lecturer_feedback = Column(Text, nullable=True)
    status = Column(String(32), nullable=False, default="assigned")  # assigned, submitted, graded
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    project_work = relationship("ProjectWork", back_populates="assigned_students")
    student_user = relationship("User", foreign_keys=[student_user_id])


class ThesisArchiveRecord(Base):
    __tablename__ = "thesis_archive_records"

    id = Column(Integer, primary_key=True, index=True)
    paper_id = Column(Integer, ForeignKey("papers.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    archive_ref_code = Column(String(80), nullable=False, index=True)
    archived_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    archived_by_name = Column(String(200), nullable=True)
    preservation_status = Column(String(32), nullable=False, default="Archived")  # Archived, Embargoed, Restored
    archive_notes = Column(Text, nullable=True)
    archived_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
