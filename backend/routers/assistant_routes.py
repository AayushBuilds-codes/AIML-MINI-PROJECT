# backend/routers/assistant_routes.py
import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

import assistant_service
import auth_service
import models
import schemas
from database import get_db

router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.post("/chat")
def assistant_chat(
    payload: schemas.AssistantChatRequest,
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    result = assistant_service.chat_with_assistant(
        db=db,
        message=payload.message,
        session_key=payload.session_key or "public",
        current_page=payload.current_page or "/",
        user=user,
    )
    return {"status": "success", **result}


@router.get("/history")
def assistant_history(
    session_key: str = "public",
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    effective_session = f"u{user.user_id}" if user else session_key
    rows = (
        db.query(models.AssistantMessage)
        .filter(models.AssistantMessage.session_key == effective_session)
        .order_by(models.AssistantMessage.msg_id.asc())
        .limit(60)
        .all()
    )
    return {
        "status": "success",
        "messages": [
            {
                "msg_id": r.msg_id,
                "role": r.role,
                "content": r.content,
                "sources": json.loads(r.sources_json) if r.sources_json else [],
                "feedback": r.feedback,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.get("/knowledge")
def list_assistant_knowledge(
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    entries = assistant_service.list_knowledge(db, user_id=user.user_id if user else None)
    return {
        "status": "success",
        "entries": [
            {
                "entry_id": e.entry_id,
                "user_id": e.user_id,
                "title": e.title,
                "category": e.category,
                "content": e.content,
                "keywords": e.keywords,
                "source": e.source,
                "hit_count": e.hit_count,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in entries
        ],
    }


@router.post("/train")
def train_assistant_knowledge(
    payload: schemas.AssistantTrainRequest,
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    target_uid = user.user_id if (user and payload.scope != "global") else None
    entry = assistant_service.train_knowledge(
        db=db,
        title=payload.title,
        content=payload.content,
        category=payload.category or "Custom Knowledge",
        keywords=payload.keywords or "",
        user_id=target_uid,
        source="trained",
    )
    if user:
        db.add(models.AuditLog(user_id=user.user_id, action="ASSISTANT_TRAINED", category="AI_GUIDE", details=f"Trained AI on '{entry.title}'."))
        db.commit()
    return {
        "status": "success",
        "entry": {
            "entry_id": entry.entry_id,
            "title": entry.title,
            "category": entry.category,
            "content": entry.content,
            "source": entry.source,
            "hit_count": entry.hit_count,
        },
    }


@router.post("/feedback")
def submit_assistant_feedback(
    payload: schemas.AssistantFeedbackRequest,
    user: Optional[models.User] = Depends(auth_service.get_optional_user),
    db: Session = Depends(get_db),
):
    msg = db.query(models.AssistantMessage).filter(models.AssistantMessage.msg_id == payload.msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Assistant message not found.")
    msg.feedback = payload.rating
    db.commit()

    learned_id = None
    if payload.correction and payload.correction.strip():
        prev_q = (
            db.query(models.AssistantMessage)
            .filter(
                models.AssistantMessage.session_key == msg.session_key,
                models.AssistantMessage.msg_id < msg.msg_id,
                models.AssistantMessage.role == "user",
            )
            .order_by(models.AssistantMessage.msg_id.desc())
            .first()
        )
        title = prev_q.content[:80] if prev_q else "User Feedback Correction"
        learned = assistant_service.train_knowledge(
            db=db,
            title=title,
            content=payload.correction.strip(),
            category="Feedback Learned",
            keywords=title,
            user_id=user.user_id if user else None,
            source="feedback",
        )
        learned_id = learned.entry_id
    return {"status": "success", "msg_id": msg.msg_id, "feedback": msg.feedback, "learned_entry_id": learned_id}


@router.delete("/knowledge/{entry_id}")
def delete_assistant_knowledge(
    entry_id: int,
    user: models.User = Depends(auth_service.require_current_user),
    db: Session = Depends(get_db),
):
    entry = db.query(models.KnowledgeEntry).filter(models.KnowledgeEntry.entry_id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Knowledge entry not found.")
    if entry.user_id is not None and entry.user_id != user.user_id:
        raise HTTPException(status_code=403, detail="Unauthorized.")
    db.delete(entry)
    db.commit()
    return {"status": "deleted", "entry_id": entry_id}
