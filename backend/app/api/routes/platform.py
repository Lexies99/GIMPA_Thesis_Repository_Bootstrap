from __future__ import annotations

import csv
import io
import os
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import desc, func, or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models.base import Base
from app.models.paper import Paper
from app.models.platform_features import (
    ProjectWork,
    ProjectWorkStudent,
    SystemAuditTrack,
    TermsAcceptance,
    TermsPolicy,
    ThesisArchiveRecord,
)
from app.models.user import User
from app.models.user_role import UserRole
from app.services.import_service import load_rows_from_upload
from app.services.notification_service import create_notification
from app.services.user_service import has_role

router = APIRouter(prefix="/platform", tags=["platform"])

PROJECT_WORK_UPLOAD_DIR = Path("uploads/project_work")
PROJECT_WORK_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

_PLATFORM_TABLES_ENSURED = False

DEFAULT_REGISTRAR_TERMS = (
    "GIMPA Institutional Thesis Repository — Registrant & Staff Terms and Conditions (v1.0)\n\n"
    "1. Institutional Accountability: By registering to use the GIMPA Thesis & Project Management System, "
    "you affirm that all personal, departmental, and student records entered into the platform are accurate and authorized.\n"
    "2. Issuance of Student Terms: Any administrator, coordinator, lecturer, or registrar who registers or uploads "
    "students into this platform is responsible for issuing and ensuring student adherence to the GIMPA Student Terms & Conditions.\n"
    "3. Academic Integrity & Data Privacy: All manuscripts, grading rubrics, examiner reports, and student records are "
    "confidential institutional assets governed by GIMPA Data Protection and Academic Integrity policies.\n"
    "4. Audit Trail Consent: All actions—including account creation, role changes, supervisor assignments, grading, "
    "project work uploads, and archival certifications—are permanently recorded in the institutional Audit Track."
)

DEFAULT_STUDENT_TERMS = (
    "GIMPA Institutional Thesis Repository — Student Terms and Conditions (v1.0)\n\n"
    "1. Originality & Anti-Plagiarism: You certify that all thesis chapters, proposals, and project work submitted "
    "are your own original scholarly work and comply with GIMPA's similarity ceiling (< 20%).\n"
    "2. One Active Submission Policy: You may work on only one active thesis submission at a time until it is fully "
    "certified and archived before commencing a subsequent degree thesis.\n"
    "3. Authorized Project Work: You may only access and submit to Project Work spaces to which your lecturer has "
    "explicitly uploaded and authorized your Student ID / GIMPA email.\n"
    "4. Institutional Archiving & Licensing: Upon final certification, you grant GIMPA Library a non-exclusive right "
    "to preserve and archive your thesis in the GIMPA Institutional Repository and Thesis Archives.\n"
    "5. Audit & Compliance: Your acceptance of these terms (issued by the institutional registrar/administrator who "
    "registered your account) is logged in the GIMPA Audit Track."
)


def ensure_platform_tables(db: Session) -> None:
    global _PLATFORM_TABLES_ENSURED
    if _PLATFORM_TABLES_ENSURED:
        return
    try:
        Base.metadata.create_all(bind=db.get_bind())
        # Seed default Terms policies if missing
        for aud, title, content in [
            ("registrar", "Registrant & Institutional Staff Terms and Conditions", DEFAULT_REGISTRAR_TERMS),
            ("student", "Student Academic Integrity & Repository Terms and Conditions", DEFAULT_STUDENT_TERMS),
        ]:
            exists = db.query(TermsPolicy).filter(TermsPolicy.audience == aud).first()
            if not exists:
                db.add(
                    TermsPolicy(
                        audience=aud,
                        version="1.0",
                        title=title,
                        content=content,
                        updated_by_name="GIMPA Academic Registry",
                    )
                )
        db.commit()
        _PLATFORM_TABLES_ENSURED = True
    except Exception:
        pass


def record_audit_event(
    db: Session,
    *,
    actor: User | None,
    category: str,
    action: str,
    target_type: str | None = None,
    target_id: str | int | None = None,
    details: str | None = None,
    ip_address: str | None = None,
) -> None:
    try:
        ensure_platform_tables(db)
        entry = SystemAuditTrack(
            actor_id=actor.id if actor else None,
            actor_name=(actor.full_name or actor.email) if actor else "System",
            actor_email=actor.email if actor else "system@gimpa.edu.gh",
            actor_role=actor.role if actor else "system",
            category=category.upper(),
            action=action,
            target_type=target_type,
            target_id=str(target_id) if target_id is not None else None,
            details=details,
            ip_address=ip_address,
        )
        db.add(entry)
        db.commit()
    except Exception:
        pass


def _is_staff_or_admin(db: Session, user: User) -> bool:
    return bool(
        user.is_admin
        or has_role(db, user, "system_admin")
        or has_role(db, user, "deputy_rector")
        or has_role(db, user, "dean")
        or has_role(db, user, "hod")
        or has_role(db, user, "project_coordinator")
        or has_role(db, user, "project_supervisor")
        or has_role(db, user, "lecturer")
        or has_role(db, user, "librarian")
        or has_role(db, user, "head_library")
    )


def _is_audit_viewer(db: Session, user: User) -> bool:
    return bool(
        user.is_admin
        or has_role(db, user, "system_admin")
        or has_role(db, user, "deputy_rector")
        or has_role(db, user, "dean")
        or has_role(db, user, "hod")
        or has_role(db, user, "project_coordinator")
        or has_role(db, user, "head_library")
    )


# ─────────────────────────────────────────────────────────────────────────────
# 1. AUDIT TRACK ENDPOINTS
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/audit-track")
def list_audit_track(
    category: str | None = Query(None),
    search: str | None = Query(None),
    limit: int = Query(150, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    query = db.query(SystemAuditTrack)

    if not _is_audit_viewer(db, current_user):
        # Non-admin users only see their own audit records
        query = query.filter(SystemAuditTrack.actor_id == current_user.id)

    if category and category.upper() != "ALL":
        query = query.filter(SystemAuditTrack.category == category.upper())
    if search and search.strip():
        q = f"%{search.strip()}%"
        query = query.filter(
            or_(
                SystemAuditTrack.actor_name.ilike(q),
                SystemAuditTrack.actor_email.ilike(q),
                SystemAuditTrack.action.ilike(q),
                SystemAuditTrack.details.ilike(q),
                SystemAuditTrack.category.ilike(q),
            )
        )

    rows = query.order_by(desc(SystemAuditTrack.created_at)).limit(limit).all()
    return [
        {
            "id": r.id,
            "actor_id": r.actor_id,
            "actor_name": r.actor_name,
            "actor_email": r.actor_email,
            "actor_role": r.actor_role,
            "category": r.category,
            "action": r.action,
            "target_type": r.target_type,
            "target_id": r.target_id,
            "details": r.details,
            "ip_address": r.ip_address,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


# ─────────────────────────────────────────────────────────────────────────────
# 2. TERMS & CONDITIONS (REGISTRANTS & STUDENTS)
# ─────────────────────────────────────────────────────────────────────────────
class TermsAcceptPayload(BaseModel):
    audience: str = "student"  # "student" or "registrar"
    issued_by_name: Optional[str] = None


class TermsPolicyUpdatePayload(BaseModel):
    audience: str = "student"  # "student" or "registrar"
    version: str = "1.1"
    title: str
    content: str
    notify_students: bool = True


@router.get("/terms/public")
def get_public_terms(db: Session = Depends(get_db)):
    """Publicly accessible Terms & Conditions for registration screens."""
    ensure_platform_tables(db)
    policies = db.query(TermsPolicy).all()
    by_aud = {
        p.audience: {
            "audience": p.audience,
            "version": p.version,
            "title": p.title,
            "content": p.content,
            "updated_by_name": p.updated_by_name,
            "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        }
        for p in policies
    }
    return by_aud


@router.get("/terms/status")
def get_my_terms_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    is_student = current_user.role in {"student", "member"} and not _is_staff_or_admin(db, current_user)
    audience = "student" if is_student else "registrar"

    student_policy = db.query(TermsPolicy).filter(TermsPolicy.audience == "student").first()
    registrar_policy = db.query(TermsPolicy).filter(TermsPolicy.audience == "registrar").first()
    active_policy = student_policy if audience == "student" else registrar_policy

    latest_acc = (
        db.query(TermsAcceptance)
        .filter(
            TermsAcceptance.user_id == current_user.id,
            TermsAcceptance.audience == audience,
        )
        .order_by(desc(TermsAcceptance.accepted_at))
        .first()
    )

    accepted_current = bool(
        latest_acc
        and latest_acc.accepted
        and active_policy
        and latest_acc.terms_version == active_policy.version
    )

    # Also return acceptance summary for admins/registrars
    acceptances_list = []
    if _is_audit_viewer(db, current_user):
        rows = (
            db.query(TermsAcceptance)
            .order_by(desc(TermsAcceptance.accepted_at))
            .limit(100)
            .all()
        )
        for r in rows:
            acceptances_list.append(
                {
                    "id": r.id,
                    "user_id": r.user_id,
                    "user_name": (r.user.full_name or r.user.email) if r.user else f"User #{r.user_id}",
                    "user_email": r.user.email if r.user else "",
                    "audience": r.audience,
                    "terms_version": r.terms_version,
                    "issued_by_name": r.issued_by_name or "Institutional Registrar",
                    "accepted": r.accepted,
                    "accepted_at": r.accepted_at.isoformat() if r.accepted_at else None,
                }
            )

    return {
        "audience": audience,
        "accepted_current": accepted_current,
        "accepted_at": latest_acc.accepted_at.isoformat() if latest_acc and latest_acc.accepted_at else None,
        "issued_by_name": (latest_acc.issued_by_name if latest_acc and latest_acc.issued_by_name else (active_policy.updated_by_name if active_policy else "GIMPA Academic Registry")),
        "active_policy": {
            "audience": active_policy.audience,
            "version": active_policy.version,
            "title": active_policy.title,
            "content": active_policy.content,
            "updated_by_name": active_policy.updated_by_name,
        }
        if active_policy
        else None,
        "student_policy": {
            "audience": student_policy.audience,
            "version": student_policy.version,
            "title": student_policy.title,
            "content": student_policy.content,
            "updated_by_name": student_policy.updated_by_name,
        }
        if student_policy
        else None,
        "registrar_policy": {
            "audience": registrar_policy.audience,
            "version": registrar_policy.version,
            "title": registrar_policy.title,
            "content": registrar_policy.content,
            "updated_by_name": registrar_policy.updated_by_name,
        }
        if registrar_policy
        else None,
        "acceptances": acceptances_list,
    }


@router.post("/terms/accept")
def accept_terms(
    payload: TermsAcceptPayload,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    aud = "student" if payload.audience == "student" else "registrar"
    policy = db.query(TermsPolicy).filter(TermsPolicy.audience == aud).first()
    version = policy.version if policy else "1.0"
    issuer = payload.issued_by_name or (policy.updated_by_name if policy else "GIMPA Academic Registry")

    rec = TermsAcceptance(
        user_id=current_user.id,
        audience=aud,
        terms_version=version,
        issued_by_name=issuer,
        accepted=True,
    )
    db.add(rec)
    db.commit()

    record_audit_event(
        db,
        actor=current_user,
        category="TERMS",
        action=f"Accepted {aud.title()} Terms & Conditions (v{version})",
        target_type="TermsPolicy",
        target_id=version,
        details=f"User {current_user.full_name or current_user.email} accepted {aud} Terms & Conditions v{version} issued by {issuer}.",
        ip_address=request.client.host if request.client else None,
    )
    return {"status": "accepted", "audience": aud, "version": version}


@router.post("/terms/policy")
def update_terms_policy(
    payload: TermsPolicyUpdatePayload,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    if not _is_staff_or_admin(db, current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only registered staff/admins can issue Terms & Conditions.")

    aud = "student" if payload.audience == "student" else "registrar"
    policy = db.query(TermsPolicy).filter(TermsPolicy.audience == aud).first()
    issuer_name = current_user.full_name or current_user.email
    if not policy:
        policy = TermsPolicy(audience=aud, title=payload.title, content=payload.content, version=payload.version)
        db.add(policy)
    else:
        policy.title = payload.title.strip()
        policy.content = payload.content.strip()
        policy.version = payload.version.strip() or "1.1"
    policy.updated_by_id = current_user.id
    policy.updated_by_name = issuer_name
    policy.updated_at = datetime.now(timezone.utc)
    db.commit()

    notified = 0
    if aud == "student" and payload.notify_students:
        students = db.query(User).filter(User.role.in_(["student", "member"]), User.is_active.is_(True)).all()
        for st in students:
            create_notification(
                db,
                user_id=st.id,
                ntype="terms_issued",
                message=f"{issuer_name} issued updated Student Terms & Conditions (v{policy.version}). Please review and accept them in the portal.",
            )
            notified += 1

    record_audit_event(
        db,
        actor=current_user,
        category="TERMS",
        action=f"Issued {aud.title()} Terms & Conditions (v{policy.version})",
        target_type="TermsPolicy",
        target_id=policy.version,
        details=f"{issuer_name} updated and issued {aud} T&C v{policy.version} ({notified} student(s) notified).",
        ip_address=request.client.host if request.client else None,
    )
    return {"status": "updated", "version": policy.version, "notified_students": notified}


# ─────────────────────────────────────────────────────────────────────────────
# 3. PROJECT WORK (LECTURER-INITIATED, STRICTLY RESTRICTED TO UPLOADED STUDENTS)
# ─────────────────────────────────────────────────────────────────────────────
def _serialize_project_work(pw: ProjectWork, include_all_students: bool, current_user: User) -> dict:
    my_email = (current_user.email or "").strip().lower()
    my_sid = (current_user.school_id or "").strip().lower()

    students_out = []
    for st in pw.assigned_students:
        is_mine = (
            (st.student_user_id is not None and st.student_user_id == current_user.id)
            or (st.student_email and st.student_email.strip().lower() == my_email)
            or (my_sid and st.student_id_code and st.student_id_code.strip().lower() == my_sid)
        )
        if include_all_students or is_mine:
            students_out.append(
                {
                    "id": st.id,
                    "student_user_id": st.student_user_id,
                    "student_id_code": st.student_id_code,
                    "student_email": st.student_email,
                    "student_name": st.student_name,
                    "submission_file_name": st.submission_file_name,
                    "submission_notes": st.submission_notes,
                    "submitted_at": st.submitted_at.isoformat() if st.submitted_at else None,
                    "grade": st.grade,
                    "lecturer_feedback": st.lecturer_feedback,
                    "status": st.status,
                }
            )

    return {
        "id": pw.id,
        "title": pw.title,
        "course_code": pw.course_code,
        "description": pw.description,
        "instructions": pw.instructions,
        "academic_year": pw.academic_year,
        "semester": pw.semester,
        "deadline": pw.deadline.isoformat() if pw.deadline else None,
        "school": pw.school,
        "department": pw.department,
        "lecturer_id": pw.lecturer_id,
        "lecturer_name": pw.lecturer_name,
        "status": pw.status,
        "created_at": pw.created_at.isoformat() if pw.created_at else None,
        "assigned_count": len(pw.assigned_students),
        "submitted_count": sum(1 for s in pw.assigned_students if s.status in {"submitted", "graded"}),
        "students": students_out,
    }


def _attach_students_to_project(
    db: Session,
    pw: ProjectWork,
    raw_entries: list[dict[str, str]],
) -> tuple[int, list[str]]:
    added = 0
    notes: list[str] = []
    existing_keys = {
        (s.student_email or "").strip().lower()
        for s in pw.assigned_students
        if s.student_email
    } | {
        (s.student_id_code or "").strip().lower()
        for s in pw.assigned_students
        if s.student_id_code
    }

    for entry in raw_entries:
        norm = {("".join(c for c in (k or "").lower() if c.isalnum())): (v or "").strip() for k, v in entry.items()}
        email = norm.get("email") or norm.get("schoolemail") or norm.get("studentemail") or ""
        sid = norm.get("studentid") or norm.get("schoolid") or norm.get("id") or norm.get("indexnumber") or ""
        name = norm.get("studentname") or norm.get("fullname") or norm.get("name") or ""

        if not email and not sid:
            continue

        matched_user = None
        if email:
            matched_user = db.query(User).filter(func.lower(User.email) == email.lower()).first()
        if not matched_user and sid:
            matched_user = db.query(User).filter(func.lower(User.school_id) == sid.lower()).first()

        final_email = (matched_user.email if matched_user else email).strip().lower()
        final_sid = (matched_user.school_id if matched_user and matched_user.school_id else sid).strip()
        final_name = (matched_user.full_name if matched_user and matched_user.full_name else name) or final_email or final_sid

        if (final_email and final_email in existing_keys) or (final_sid and final_sid.lower() in existing_keys):
            continue

        row = ProjectWorkStudent(
            project_work_id=pw.id,
            student_user_id=matched_user.id if matched_user else None,
            student_id_code=final_sid or None,
            student_email=final_email or None,
            student_name=final_name,
            status="assigned",
        )
        db.add(row)
        if final_email:
            existing_keys.add(final_email)
        if final_sid:
            existing_keys.add(final_sid.lower())
        added += 1

        if matched_user:
            create_notification(
                db,
                user_id=matched_user.id,
                ntype="project_work_assigned",
                message=f"Lecturer {pw.lecturer_name} has authorized you for Project Work: '{pw.title}' ({pw.course_code or 'Project'}). Open Project Work in the left menu to view instructions and submit.",
            )
    return added, notes


@router.get("/project-works")
def list_project_works(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    is_staff = _is_staff_or_admin(db, current_user)
    is_admin_or_lead = _is_audit_viewer(db, current_user)

    if is_admin_or_lead:
        items = db.query(ProjectWork).order_by(desc(ProjectWork.created_at)).all()
        return [_serialize_project_work(pw, True, current_user) for pw in items]

    if is_staff:
        # Lecturers / Supervisors see project works they initiated
        items = (
            db.query(ProjectWork)
            .filter(ProjectWork.lecturer_id == current_user.id)
            .order_by(desc(ProjectWork.created_at))
            .all()
        )
        return [_serialize_project_work(pw, True, current_user) for pw in items]

    # STRICT STUDENT RESTRICTION: Students ONLY see project works where they were explicitly uploaded/assigned
    my_email = (current_user.email or "").strip().lower()
    my_sid = (current_user.school_id or "").strip().lower()
    conds = [ProjectWorkStudent.student_user_id == current_user.id]
    if my_email:
        conds.append(func.lower(ProjectWorkStudent.student_email) == my_email)
    if my_sid:
        conds.append(func.lower(ProjectWorkStudent.student_id_code) == my_sid)

    assigned_pw_ids = [
        r[0]
        for r in db.query(ProjectWorkStudent.project_work_id).filter(or_(*conds)).distinct().all()
    ]
    if not assigned_pw_ids:
        return []

    items = (
        db.query(ProjectWork)
        .filter(ProjectWork.id.in_(assigned_pw_ids))
        .order_by(desc(ProjectWork.created_at))
        .all()
    )
    return [_serialize_project_work(pw, False, current_user) for pw in items]


@router.post("/project-works", status_code=status.HTTP_201_CREATED)
async def create_project_work(
    request: Request,
    title: str = Form(...),
    course_code: str = Form(""),
    description: str = Form(""),
    instructions: str = Form(""),
    academic_year: str = Form("2025/2026"),
    semester: str = Form("Semester 1"),
    deadline: str = Form(""),
    manual_students: str = Form(""),  # comma or newline separated emails / Student IDs
    students_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    if not _is_staff_or_admin(db, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only lecturers, supervisors, coordinators, HODs, or admins can initiate a Project Work.",
        )

    parsed_deadline = None
    if deadline.strip():
        try:
            parsed_deadline = date.fromisoformat(deadline.strip())
        except ValueError:
            parsed_deadline = None

    pw = ProjectWork(
        title=title.strip(),
        course_code=course_code.strip() or None,
        description=description.strip() or None,
        instructions=instructions.strip() or None,
        academic_year=academic_year.strip() or "2025/2026",
        semester=semester.strip() or "Semester 1",
        deadline=parsed_deadline,
        school=current_user.school,
        department=current_user.department,
        lecturer_id=current_user.id,
        lecturer_name=current_user.full_name or current_user.email,
        status="active",
    )
    db.add(pw)
    db.flush()

    raw_entries: list[dict[str, str]] = []
    if students_file and students_file.filename:
        raw_bytes = await students_file.read()
        try:
            raw_entries.extend(load_rows_from_upload(students_file.filename, raw_bytes))
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Failed to parse student file: {exc}")

    if manual_students.strip():
        for token in [t.strip() for t in manual_students.replace("\n", ",").split(",") if t.strip()]:
            if "@" in token:
                raw_entries.append({"email": token})
            else:
                raw_entries.append({"student_id": token})

    added_count, _ = _attach_students_to_project(db, pw, raw_entries)
    db.commit()
    db.refresh(pw)

    record_audit_event(
        db,
        actor=current_user,
        category="PROJECT_WORK",
        action="Initiated Project Work",
        target_type="ProjectWork",
        target_id=pw.id,
        details=f"Lecturer {pw.lecturer_name} initiated '{pw.title}' ({pw.course_code or 'N/A'}) and authorized {added_count} student(s).",
        ip_address=request.client.host if request.client else None,
    )
    return _serialize_project_work(pw, True, current_user)


@router.post("/project-works/{project_id}/upload-students")
async def upload_project_work_students(
    project_id: int,
    request: Request,
    manual_students: str = Form(""),
    students_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    pw = db.query(ProjectWork).filter(ProjectWork.id == project_id).first()
    if not pw:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project Work not found")
    if pw.lecturer_id != current_user.id and not _is_audit_viewer(db, current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the initiating lecturer or admin can upload students.")

    raw_entries: list[dict[str, str]] = []
    if students_file and students_file.filename:
        raw_bytes = await students_file.read()
        raw_entries.extend(load_rows_from_upload(students_file.filename, raw_bytes))
    if manual_students.strip():
        for token in [t.strip() for t in manual_students.replace("\n", ",").split(",") if t.strip()]:
            if "@" in token:
                raw_entries.append({"email": token})
            else:
                raw_entries.append({"student_id": token})

    added_count, _ = _attach_students_to_project(db, pw, raw_entries)
    db.commit()
    db.refresh(pw)

    record_audit_event(
        db,
        actor=current_user,
        category="PROJECT_WORK",
        action="Uploaded Authorized Students",
        target_type="ProjectWork",
        target_id=pw.id,
        details=f"Added {added_count} authorized student(s) to Project Work '{pw.title}'.",
        ip_address=request.client.host if request.client else None,
    )
    return _serialize_project_work(pw, True, current_user)


@router.delete("/project-works/{project_id}/students/{assignment_id}")
def remove_project_work_student(
    project_id: int,
    assignment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    pw = db.query(ProjectWork).filter(ProjectWork.id == project_id).first()
    if not pw:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project Work not found")
    if pw.lecturer_id != current_user.id and not _is_audit_viewer(db, current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")

    st = db.query(ProjectWorkStudent).filter(
        ProjectWorkStudent.id == assignment_id,
        ProjectWorkStudent.project_work_id == project_id,
    ).first()
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student assignment not found")
    db.delete(st)
    db.commit()
    return {"status": "removed"}


@router.post("/project-works/{project_id}/submit")
async def submit_project_work(
    project_id: int,
    request: Request,
    notes: str = Form(""),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    pw = db.query(ProjectWork).filter(ProjectWork.id == project_id).first()
    if not pw:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project Work not found")

    my_email = (current_user.email or "").strip().lower()
    my_sid = (current_user.school_id or "").strip().lower()

    assignment = next(
        (
            s
            for s in pw.assigned_students
            if (s.student_user_id == current_user.id)
            or (s.student_email and s.student_email.strip().lower() == my_email)
            or (my_sid and s.student_id_code and s.student_id_code.strip().lower() == my_sid)
        ),
        None,
    )
    if not assignment:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Denied: Only students explicitly uploaded by the lecturer for this Project Work can submit.",
        )

    safe_name = f"{uuid.uuid4().hex[:10]}_{os.path.basename(file.filename or 'project_work.pdf')}"
    dest_path = PROJECT_WORK_UPLOAD_DIR / safe_name
    content = await file.read()
    dest_path.write_bytes(content)

    assignment.student_user_id = current_user.id
    assignment.submission_file_name = file.filename or safe_name
    assignment.submission_file_path = str(dest_path)
    assignment.submission_notes = notes.strip() or None
    assignment.submitted_at = datetime.now(timezone.utc)
    assignment.status = "submitted"
    db.add(assignment)
    db.commit()

    create_notification(
        db,
        user_id=pw.lecturer_id,
        ntype="project_work_submitted",
        message=f"Student {current_user.full_name or current_user.email} submitted work for Project Work '{pw.title}'.",
    )
    record_audit_event(
        db,
        actor=current_user,
        category="PROJECT_WORK",
        action="Submitted Project Work",
        target_type="ProjectWork",
        target_id=pw.id,
        details=f"Authorized student {current_user.full_name or current_user.email} uploaded '{assignment.submission_file_name}' for '{pw.title}'.",
        ip_address=request.client.host if request.client else None,
    )
    db.refresh(pw)
    return _serialize_project_work(pw, False, current_user)


class ProjectWorkGradePayload(BaseModel):
    grade: float
    lecturer_feedback: str = ""


@router.post("/project-works/{project_id}/students/{assignment_id}/grade")
def grade_project_work_submission(
    project_id: int,
    assignment_id: int,
    payload: ProjectWorkGradePayload,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    pw = db.query(ProjectWork).filter(ProjectWork.id == project_id).first()
    if not pw:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project Work not found")
    if pw.lecturer_id != current_user.id and not _is_audit_viewer(db, current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to grade this Project Work.")

    st = db.query(ProjectWorkStudent).filter(
        ProjectWorkStudent.id == assignment_id,
        ProjectWorkStudent.project_work_id == project_id,
    ).first()
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student assignment not found")

    st.grade = payload.grade
    st.lecturer_feedback = payload.lecturer_feedback.strip() or None
    st.status = "graded"
    db.add(st)
    db.commit()

    if st.student_user_id:
        create_notification(
            db,
            user_id=st.student_user_id,
            ntype="project_work_graded",
            message=f"Your submission for Project Work '{pw.title}' was graded: {payload.grade}/100.",
        )

    record_audit_event(
        db,
        actor=current_user,
        category="PROJECT_WORK",
        action="Graded Project Work Submission",
        target_type="ProjectWork",
        target_id=pw.id,
        details=f"Graded {st.student_name} ({payload.grade}/100) on '{pw.title}'.",
        ip_address=request.client.host if request.client else None,
    )
    db.refresh(pw)
    return _serialize_project_work(pw, True, current_user)


@router.get("/project-works/{project_id}/students/{assignment_id}/download")
def download_project_work_submission(
    project_id: int,
    assignment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    st = db.query(ProjectWorkStudent).filter(
        ProjectWorkStudent.id == assignment_id,
        ProjectWorkStudent.project_work_id == project_id,
    ).first()
    if not st or not st.submission_file_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submitted file not found")
    path = Path(st.submission_file_path)
    if not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File no longer exists on disk")
    return FileResponse(path=path, filename=st.submission_file_name or path.name)


# ─────────────────────────────────────────────────────────────────────────────
# 4. THESIS ARCHIVES
# ─────────────────────────────────────────────────────────────────────────────
class ArchiveUpdatePayload(BaseModel):
    preservation_status: str = "Archived"  # Archived, Embargoed, Restored
    archive_notes: str = ""


@router.get("/archives")
def list_thesis_archives(
    q: str | None = Query(None),
    year: int | None = Query(None),
    school: str | None = Query(None),
    department: str | None = Query(None),
    degree_level: str | None = Query(None),
    preservation_status: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    archived_statuses = [
        "approved",
        "published",
        "phase5_published",
        "phase5_certified",
        "approved_for_library",
        "phase5_approved_for_library",
    ]
    papers = (
        db.query(Paper)
        .filter(or_(Paper.status.in_(archived_statuses), Paper.is_public.is_(True)))
        .order_by(desc(Paper.created_at), desc(Paper.id))
        .limit(500)
        .all()
    )

    records_by_paper = {
        r.paper_id: r for r in db.query(ThesisArchiveRecord).all()
    }

    items = []
    for p in papers:
        rec = records_by_paper.get(p.id)
        pub_year = p.publication_date.year if p.publication_date else (p.created_at.year if p.created_at else date.today().year)
        ref_code = rec.archive_ref_code if rec else f"GIMPA-ARC-{pub_year}-{p.id:04d}"
        pres_status = rec.preservation_status if rec else "Archived"
        deg = p.degree_level or p.publication_type or "Thesis"
        author_names = [a.name for a in (p.authors or []) if a.name]
        sch = p.university or (p.created_by.school if getattr(p, "created_by", None) and p.created_by else "GIMPA")
        dept = p.discipline or (p.created_by.department if getattr(p, "created_by", None) and p.created_by else "General")

        if year and pub_year != year:
            continue
        if school and school != "ALL" and school.lower() not in (sch or "").lower():
            continue
        if department and department != "ALL" and department.lower() not in (dept or "").lower():
            continue
        if degree_level and degree_level != "ALL" and degree_level.lower() not in (deg or "").lower():
            continue
        if preservation_status and preservation_status != "ALL" and pres_status.lower() != preservation_status.lower():
            continue
        if q and q.strip():
            ql = q.strip().lower()
            hay = f"{p.title} {ref_code} {' '.join(author_names)} {sch} {dept} {deg} {p.abstract or ''}".lower()
            if ql not in hay:
                continue

        items.append(
            {
                "paper_id": p.id,
                "archive_ref_code": ref_code,
                "title": p.title,
                "abstract": p.abstract,
                "authors": author_names or ["GIMPA Scholar"],
                "school": sch,
                "department": dept,
                "degree_level": deg,
                "year": pub_year,
                "status": p.status,
                "preservation_status": pres_status,
                "archive_notes": rec.archive_notes if rec else "Certified & permanently preserved in GIMPA Institutional Thesis Archives.",
                "archived_by_name": rec.archived_by_name if rec else "GIMPA Library Archives",
                "archived_at": (rec.archived_at.isoformat() if rec and rec.archived_at else (p.created_at.isoformat() if p.created_at else None)),
                "file_name": p.file_name,
            }
        )

    return items


@router.post("/archives/{paper_id}")
def update_thesis_archive_record(
    paper_id: int,
    payload: ArchiveUpdatePayload,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ensure_platform_tables(db)
    is_allowed = bool(
        current_user.is_admin
        or has_role(db, current_user, "system_admin")
        or has_role(db, current_user, "librarian")
        or has_role(db, current_user, "head_library")
        or has_role(db, current_user, "deputy_rector")
    )
    if not is_allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Librarians or System Admins can manage archive preservation status.")

    paper = db.query(Paper).filter(Paper.id == paper_id).first()
    if not paper:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thesis paper not found")

    pub_year = paper.publication_date.year if paper.publication_date else date.today().year
    rec = db.query(ThesisArchiveRecord).filter(ThesisArchiveRecord.paper_id == paper_id).first()
    if not rec:
        rec = ThesisArchiveRecord(
            paper_id=paper_id,
            archive_ref_code=f"GIMPA-ARC-{pub_year}-{paper_id:04d}",
        )
        db.add(rec)

    rec.preservation_status = payload.preservation_status
    rec.archive_notes = payload.archive_notes.strip() or rec.archive_notes
    rec.archived_by_id = current_user.id
    rec.archived_by_name = current_user.full_name or current_user.email
    rec.archived_at = datetime.now(timezone.utc)
    if payload.preservation_status == "Embargoed":
        paper.is_public = False
    elif payload.preservation_status in {"Archived", "Restored"}:
        paper.is_public = True

    db.commit()

    record_audit_event(
        db,
        actor=current_user,
        category="ARCHIVE",
        action=f"Updated Archive Status to {payload.preservation_status}",
        target_type="Paper",
        target_id=paper_id,
        details=f"Archive {rec.archive_ref_code} ('{paper.title}') set to {payload.preservation_status}. Notes: {payload.archive_notes}",
        ip_address=request.client.host if request.client else None,
    )
    return {"status": "ok", "archive_ref_code": rec.archive_ref_code, "preservation_status": rec.preservation_status}
