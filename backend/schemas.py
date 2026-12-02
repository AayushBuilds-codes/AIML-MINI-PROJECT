# backend/schemas.py
from pydantic import BaseModel, ConfigDict, Field
from typing import Optional, Dict, Any
from datetime import datetime


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    recovery_code: str = Field(..., min_length=6, max_length=64)
    new_password: str = Field(..., min_length=8, max_length=128)


class GoogleAuthRequest(BaseModel):
    id_token: Optional[str] = None
    access_token: Optional[str] = None
    code: Optional[str] = None
    redirect_uri: Optional[str] = None


class FirebaseAuthRequest(BaseModel):
    id_token: str = Field(..., min_length=20)
    name: Optional[str] = None


class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    preferences: Optional[Dict[str, Any]] = None


class SnippetScanRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=160)
    code: str = Field(..., min_length=1)
    language: Optional[str] = None


class CustomPatchRequest(BaseModel):
    alert_id: int
    replacement_code: str
    explanation: Optional[str] = "Applied custom analyst remediation."


class AlertCreate(BaseModel):
    scanner: str
    rule_id: str
    cwe: str
    cve: Optional[str] = "None"
    file_path: str
    line: int
    raw_severity: str
    confidence: str
    language: Optional[str] = "Unknown"
    start_line: Optional[int] = None
    end_line: Optional[int] = None


class GoogleConfigUpdateRequest(BaseModel):
    google_client_id: str = Field(..., min_length=10)
    google_client_secret: Optional[str] = None


class AssistantChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    session_key: Optional[str] = "public"
    current_page: Optional[str] = "/"


class AssistantTrainRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    category: Optional[str] = "Custom Knowledge"
    content: str = Field(..., min_length=5, max_length=8000)
    keywords: Optional[str] = ""
    scope: Optional[str] = "account"  # account | global


class AssistantFeedbackRequest(BaseModel):
    msg_id: int
    rating: int = Field(..., ge=-1, le=1)
    correction: Optional[str] = None


class ModelTrainRuleRequest(BaseModel):
    rule_name: str = Field(..., min_length=2, max_length=80)
    cwe: str = Field(default="CWE-20", min_length=2, max_length=32)
    severity: str = Field(default="HIGH", min_length=3, max_length=16)
    language: str = Field(default="all", min_length=1, max_length=32)
    pattern: str = Field(..., min_length=2, max_length=500)
    replacement_code: str = Field(..., min_length=1, max_length=1000)
    description: Optional[str] = Field(default=None, max_length=500)


class AlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    alert_id: int
    scanner: str
    rule_id: str
    file_path: str
    timestamp: datetime
