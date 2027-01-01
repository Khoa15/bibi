import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError
from starlette.datastructures import Headers
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Receive, Scope, Send

from bibi.api import activity, fanpages, health_router, mcp_config, products, profiles
from bibi.config import get_settings
from bibi.errors import AppError, from_db_error
from bibi.schemas import ErrorResponse

logger = logging.getLogger(__name__)

ALLOWED_HOSTNAMES = frozenset({"127.0.0.1", "localhost"})

VALUE_ERROR_PREFIX = "Value error, "
FIELD_MESSAGES = {
    "missing": "Thiếu trường này",
    "string_type": "Phải là chữ",
    "int_type": "Phải là số nguyên",
    "int_parsing": "Phải là số nguyên",
    "bool_type": "Phải là đúng hoặc sai",
    "list_type": "Phải là danh sách",
    "dict_type": "Phải là đối tượng",
    "model_type": "Phải là đối tượng",
    "model_attributes_type": "Phải là đối tượng",
    "extra_forbidden": "Trường này không được phép",
    "greater_than_equal": "Giá trị quá nhỏ",
    "less_than_equal": "Giá trị quá lớn",
    "too_long": "Quá nhiều mục",
    "string_too_long": "Quá dài",
    "literal_error": "Giá trị không được hỗ trợ",
    "json_invalid": "JSON không hợp lệ",
}
FALLBACK_FIELD_MESSAGE = "Giá trị không hợp lệ"


def _error(status: int, code: str, message: str, details: dict[str, Any] | None) -> JSONResponse:
    body = ErrorResponse(code=code, message=message, details=details)
    return JSONResponse(status_code=status, content=body.model_dump())


class HostOriginGuard:
    """Rejects requests whose Host or Origin is not this machine's own address."""

    def __init__(self, app: ASGIApp, allowed_origins: frozenset[str]) -> None:
        self.app = app
        self.allowed_origins = allowed_origins

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        name, _, port = headers.get("host", "").lower().partition(":")
        if name not in ALLOWED_HOSTNAMES or not (port == "" or port.isdigit()):
            response = _error(403, "forbidden_host", "Địa chỉ truy cập không được phép", None)
            await response(scope, receive, send)
            return

        origin = headers.get("origin")
        if origin is not None and origin not in self.allowed_origins:
            response = _error(
                403,
                "forbidden_origin",
                "Trang web này không được phép gọi Bibi",
                None,
            )
            await response(scope, receive, send)
            return

        await self.app(scope, receive, send)


def _field_path(error: dict[str, Any]) -> str:
    if error["type"] == "json_invalid":
        return "body"
    return ".".join(str(part) for part in error["loc"][1:]) or "body"


def _field_message(error: dict[str, Any]) -> str:
    if error["type"] == "value_error":
        return error["msg"].removeprefix(VALUE_ERROR_PREFIX)
    return FIELD_MESSAGES.get(error["type"], FALLBACK_FIELD_MESSAGE)


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    return _error(exc.status, exc.code, exc.message, exc.details)


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    fields: dict[str, str] = {}
    for error in exc.errors():
        fields.setdefault(_field_path(error), _field_message(error))
    return _error(422, "validation_error", "Dữ liệu gửi lên không hợp lệ", {"fields": fields})


async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    if exc.status_code == 404:
        code, message = "not_found", "Không tìm thấy đường dẫn này"
    elif exc.status_code == 405:
        code, message = "method_not_allowed", "Phương thức này không được hỗ trợ cho đường dẫn này"
    else:
        code, message = "http_error", "Yêu cầu không hợp lệ"
    response = _error(exc.status_code, code, message, None)
    for name, value in (exc.headers or {}).items():
        response.headers[name] = value
    return response


async def db_error_handler(request: Request, exc: DBAPIError) -> JSONResponse:
    app_error = from_db_error(exc)
    if app_error.status == 500:
        logger.error("Lỗi database không xử lý được", exc_info=exc)
    return _error(app_error.status, app_error.code, app_error.message, None)


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Lỗi không xử lý được", exc_info=exc)
    return _error(500, "internal_error", "Có lỗi trong server Bibi", None)


ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    403: {"model": ErrorResponse, "description": "Địa chỉ hoặc trang gọi không được phép"},
    404: {"model": ErrorResponse, "description": "Không tìm thấy dữ liệu"},
    409: {"model": ErrorResponse, "description": "Xung đột với dữ liệu hiện có"},
    422: {"model": ErrorResponse, "description": "Dữ liệu gửi lên không hợp lệ"},
    500: {"model": ErrorResponse, "description": "Lỗi không xử lý được trong server"},
    503: {"model": ErrorResponse, "description": "Chưa kết nối được database"},
}


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Bibi",
        separate_input_output_schemas=False,
        responses=ERROR_RESPONSES,
    )

    app.include_router(health_router)
    for module in (products, profiles, fanpages, activity, mcp_config):
        app.include_router(module.router)

    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_error_handler)
    app.add_exception_handler(DBAPIError, db_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)

    allowed_origins = frozenset(
        f"http://{host}:{port}"
        for port in (settings.web_port, settings.api_port)
        for host in sorted(ALLOWED_HOSTNAMES)
    )
    app.add_middleware(HostOriginGuard, allowed_origins=allowed_origins)
    return app


app = create_app()
