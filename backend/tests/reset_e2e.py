"""Deletes every row of the app's tables in the e2e database, so each browser test starts empty."""

from sqlalchemy import delete

from bibi.config import get_settings
from bibi.db import session_scope
from bibi.models import ActivityLog, Fanpage, Product, ProductFanpage, ProductProfile

# Child tables come first because of the foreign keys.
TABLES = (ActivityLog, ProductFanpage, ProductProfile, Fanpage, Product)


def main() -> None:
    name = get_settings().db_name
    if not name.endswith("_e2e"):
        raise SystemExit(f"Từ chối xóa dữ liệu: database {name} không kết thúc bằng _e2e")
    with session_scope() as session:
        for model in TABLES:
            session.execute(delete(model))


if __name__ == "__main__":
    main()
