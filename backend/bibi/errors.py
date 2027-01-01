from typing import Any

from pymysql.err import InterfaceError as DriverInterfaceError
from sqlalchemy.exc import DBAPIError, InterfaceError

NOT_FOUND_MESSAGES = {
    "product": "Không tìm thấy sản phẩm",
    "fanpage": "Không tìm thấy fanpage",
    "version": "Không tìm thấy phiên bản",
    "link": "Không tìm thấy liên kết",
}


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status: int,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details


def not_found(entity: str, id: object) -> AppError:
    return AppError(
        "not_found",
        NOT_FOUND_MESSAGES[entity],
        404,
        {"entity": entity, "id": id},
    )


def conflict(code: str, message: str, **details: Any) -> AppError:
    return AppError(code, message, 409, details or None)


def invalid(code: str, message: str, **details: Any) -> AppError:
    return AppError(code, message, 422, details or None)


BUSY_DB_CODES = frozenset({1205, 1213})
CONNECTION_DB_CODES = frozenset({1040, 1045, 1049, 1053, 1129, 1130, 2002, 2003, 2006, 2013, 2055})


def from_db_error(exc: DBAPIError) -> AppError:
    code = exc.orig.args[0] if exc.orig is not None and exc.orig.args else None
    if code in BUSY_DB_CODES:
        return AppError("database_busy", "Database đang bận, hãy thử lại", 503)
    if (
        code in CONNECTION_DB_CODES
        or isinstance(exc, InterfaceError)
        or isinstance(exc.orig, DriverInterfaceError)
        or exc.connection_invalidated
    ):
        return AppError(
            "database_unavailable",
            "Chưa kết nối được database, hãy bật lại bằng ./dev",
            503,
        )
    return AppError("internal_error", "Có lỗi trong server Bibi", 500)
