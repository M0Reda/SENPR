"""
auth_jwt.py -- verify the portal backend's JWT inside the chatbot / advisor app
===============================================================================
The ASP.NET backend signs HS256 tokens (claims: sub = user id, role = role).
The chatbot trusts ONLY a verified token for "who is logged in", so a student
can never open somebody else's record by typing an ID.

Env: JWT_SECRET (same as backend JwtSettings:SecretKey), JWT_ISSUER, JWT_AUDIENCE,
     EDUBOT_REQUIRE_JWT=1 to disable the manual ID box (production / docker).
"""

from __future__ import annotations

import os
from typing import Any


def require_jwt() -> bool:
    return os.environ.get("EDUBOT_REQUIRE_JWT", "0") == "1"


def verify(token: str | None) -> dict[str, Any] | None:
    """Return {"id": ..., "role": ...} for a valid, unexpired token, else None."""
    secret = os.environ.get("JWT_SECRET")
    if not secret or not token:
        return None
    try:
        import jwt  # PyJWT
        claims = jwt.decode(
            token, secret, algorithms=["HS256"],
            issuer=os.environ.get("JWT_ISSUER", "CourseManagementApi"),
            audience=os.environ.get("JWT_AUDIENCE", "CourseManagementApiClients"),
            options={"require": ["exp", "sub"]},
        )
    except Exception:
        return None
    role = claims.get("role")
    if isinstance(role, list):
        role = role[0] if role else None
    return {"id": str(claims["sub"]), "role": role}


def token_from_request(request) -> str | None:
    """Gradio request -> token from ?token=… (set by the portal iframe)."""
    try:
        return request.query_params.get("token")
    except Exception:
        return None
