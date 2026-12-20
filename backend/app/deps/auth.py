from dataclasses import dataclass
from typing import Set, List
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError

from app.core.config import settings

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


@dataclass
class TenantUser:
    user_id: int
    company_id: int
    role_name: str
    permissions: Set[str]
    assigned_site_ids: List[int]
    is_super_admin: bool = False


def get_current_user(token: str = Depends(oauth2_scheme)) -> TenantUser:
    credentials_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
        return TenantUser(
            user_id=int(payload["sub"]),
            company_id=int(payload["cid"]),
            role_name=payload["role"],
            permissions=set(payload.get("perms", [])),
            assigned_site_ids=payload.get("sites", []),
            is_super_admin=bool(payload.get("sa", False)),
        )
    except (JWTError, KeyError, ValueError):
        raise credentials_exc


def require_permission(permission_code: str):
    """Reusable RBAC guard for any FastAPI endpoint."""
    def _checker(user: TenantUser = Depends(get_current_user)) -> TenantUser:
        if user.is_super_admin or "*" in user.permissions or permission_code in user.permissions:
            return user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Missing required permission: {permission_code}",
        )
    return _checker


def require_super_admin(user: TenantUser = Depends(get_current_user)) -> TenantUser:
    """Guard for Platform Super Admin Control Plane endpoints."""
    if user.is_super_admin or "platform:manage" in user.permissions:
        return user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Platform Super Admin access required",
    )
