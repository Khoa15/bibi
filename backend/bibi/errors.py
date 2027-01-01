from typing import Any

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
