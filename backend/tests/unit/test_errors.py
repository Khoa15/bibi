import pymysql.err
import pytest
from sqlalchemy.exc import DBAPIError, IntegrityError, InterfaceError, OperationalError

from bibi.errors import from_db_error


def _driver_error(code: int) -> pymysql.err.OperationalError:
    return pymysql.err.OperationalError(code, f"mysql error {code}")


@pytest.mark.parametrize("code", [1205, 1213])
def test_lock_conflicts_are_busy(code: int) -> None:
    error = from_db_error(OperationalError("UPDATE", {}, _driver_error(code)))
    assert (error.status, error.code) == (503, "database_busy")
    assert error.message == "Database đang bận, hãy thử lại"


@pytest.mark.parametrize("code", [1040, 1045, 1049, 1053, 1129, 1130, 2002, 2003, 2006, 2013, 2055])
def test_connection_errors_are_unavailable(code: int) -> None:
    error = from_db_error(OperationalError("SELECT 1", {}, _driver_error(code)))
    assert (error.status, error.code) == (503, "database_unavailable")
    assert error.message == "Chưa kết nối được database, hãy bật lại bằng ./dev db"


def test_driver_interface_error_is_unavailable() -> None:
    orig = pymysql.err.InterfaceError(0, "(0, '')")
    error = from_db_error(InterfaceError("SELECT 1", {}, orig))
    assert (error.status, error.code) == (503, "database_unavailable")


def test_invalidated_connection_is_unavailable() -> None:
    exc = DBAPIError("SELECT 1", {}, Exception("gone"), connection_invalidated=True)
    error = from_db_error(exc)
    assert (error.status, error.code) == (503, "database_unavailable")


def test_other_database_errors_are_internal() -> None:
    error = from_db_error(IntegrityError("INSERT", {}, _driver_error(1062)))
    assert (error.status, error.code) == (500, "internal_error")
    assert error.message == "Có lỗi trong server Bibi"
    assert error.details is None
