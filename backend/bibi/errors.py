from collections.abc import Mapping, Sequence
from typing import Any

from pymysql.err import InterfaceError as DriverInterfaceError
from sqlalchemy.exc import DBAPIError, InterfaceError

VALIDATION_MESSAGE = "Dữ liệu gửi lên không hợp lệ"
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

NOT_FOUND_MESSAGES = {
    "product": "Không tìm thấy sản phẩm",
    "fanpage": "Không tìm thấy fanpage",
    "version": "Không tìm thấy phiên bản",
    "link": "Không tìm thấy liên kết",
    "idea": "Không tìm thấy ý tưởng",
    "series": "Không tìm thấy chuỗi bài",
    "post": "Không tìm thấy bài viết",
    "variant": "Không tìm thấy bản của bài viết",
    "asset": "Không tìm thấy tài nguyên",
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


def _field_path(error: Mapping[str, Any], drop_location: bool) -> str:
    if error["type"] == "json_invalid":
        return "body"
    parts = error["loc"][1:] if drop_location else error["loc"]
    return ".".join(str(part) for part in parts) or "body"


def _field_message(error: Mapping[str, Any]) -> str:
    if error["type"] == "value_error":
        return error["msg"].removeprefix(VALUE_ERROR_PREFIX)
    return FIELD_MESSAGES.get(error["type"], FALLBACK_FIELD_MESSAGE)


def validation_error(errors: Sequence[Mapping[str, Any]], *, drop_location: bool) -> AppError:
    """Turn pydantic errors into the shared validation error.

    FastAPI prefixes each location with its request part (body, query), so HTTP drops
    that first element; a model built directly in Python has no such prefix.
    """
    fields: dict[str, str] = {}
    for error in errors:
        fields.setdefault(_field_path(error, drop_location), _field_message(error))
    return invalid("validation_error", VALIDATION_MESSAGE, fields=fields)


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
            "Chưa kết nối được database, hãy bật lại bằng ./dev db",
            503,
        )
    return AppError("internal_error", "Có lỗi trong server Bibi", 500)
