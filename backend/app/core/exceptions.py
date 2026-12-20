"""Centralized FastAPI exception handlers for consistent JSON error responses."""
import logging
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

logger = logging.getLogger("buildledger.errors")


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(IntegrityError)
    async def integrity_error_handler(request: Request, exc: IntegrityError):
        req_id = getattr(request.state, "request_id", "unknown")
        logger.warning("req_id=%s integrity_error=%s", req_id, str(exc.orig))
        return JSONResponse(
            status_code=409,
            content={
                "detail": "A record with the same unique identifier already exists or violates a relational constraint.",
                "request_id": req_id,
            },
        )

    @app.exception_handler(SQLAlchemyError)
    async def sqlalchemy_error_handler(request: Request, exc: SQLAlchemyError):
        req_id = getattr(request.state, "request_id", "unknown")
        logger.error("req_id=%s db_error=%s", req_id, str(exc))
        return JSONResponse(
            status_code=503,
            content={
                "detail": "Database operation failed. Please retry shortly.",
                "request_id": req_id,
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception):
        req_id = getattr(request.state, "request_id", "unknown")
        logger.exception("req_id=%s unhandled_exception=%s", req_id, str(exc))
        return JSONResponse(
            status_code=500,
            content={
                "detail": "An unexpected server error occurred.",
                "request_id": req_id,
            },
        )
