import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.core.middleware import RequestContextMiddleware
from app.routers import (
    alerts,
    audit,
    auth,
    boq,
    dashboard,
    imports,
    invoices,
    labor,
    ledger,
    milestones,
    parties,
    platform,
    procurement,
    reports,
    site_ops,
    sites,
    uploads,
    users,
)

APP_VERSION = "2.0.0"

app = FastAPI(title="BuildLedger Construction SaaS API", version=APP_VERSION)

app.add_middleware(RequestContextMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
register_exception_handlers(app)

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

for router_module in (
    auth,
    platform,
    sites,
    boq,
    milestones,
    invoices,
    procurement,
    labor,
    site_ops,
    reports,
    imports,
    alerts,
    parties,
    ledger,
    dashboard,
    users,
    audit,
    uploads,
):
    app.include_router(router_module.router)


@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "ok",
        "service": "buildledger-api",
        "version": APP_VERSION,
        "env": settings.APP_ENV,
    }
