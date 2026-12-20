import os
import uuid
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.core.config import settings
from app.deps.auth import TenantUser, get_current_user, require_permission

router = APIRouter(prefix="/api/v1/uploads", tags=["Uploads"])

ALLOWED_BILL_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_SITE_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".dwg", ".dxf"}


async def _store_upload(file: UploadFile, company_id: int, allowed_exts: set) -> dict:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    safe_name = os.path.basename(file.filename)
    ext = os.path.splitext(safe_name)[1].lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed_exts))}",
        )

    content = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"File exceeds {settings.MAX_UPLOAD_SIZE_MB} MB limit",
        )
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    tenant_dir = os.path.join(settings.UPLOAD_DIR, f"company_{company_id}")
    os.makedirs(tenant_dir, exist_ok=True)

    stored_name = f"{uuid.uuid4().hex}{ext}"
    file_path = os.path.join(tenant_dir, stored_name)
    with open(file_path, "wb") as f:
        f.write(content)

    return {
        "url": f"/uploads/company_{company_id}/{stored_name}",
        "filename": safe_name,
        "size_bytes": len(content),
    }


@router.post("/bill")
async def upload_bill_attachment(
    file: UploadFile = File(...),
    user: TenantUser = Depends(require_permission("ledger:create")),
):
    return await _store_upload(file, user.company_id, ALLOWED_BILL_EXTENSIONS)


@router.post("/site-file")
async def upload_site_file(
    file: UploadFile = File(...),
    user: TenantUser = Depends(get_current_user),
):
    allowed = {"*", "site_ops:log", "site_ops:manage", "ledger:create"}
    if not (user.is_super_admin or (user.permissions & allowed)):
        raise HTTPException(status_code=403, detail="Not authorized to upload site files")
    return await _store_upload(file, user.company_id, ALLOWED_SITE_EXTENSIONS)
