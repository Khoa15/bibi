import os

os.environ["BIBI_DB_NAME"] = "bibi_test"

from bibi.config import get_settings  # noqa: E402

if not get_settings().db_name.endswith("_test"):
    raise RuntimeError("Test chỉ chạy trên database có tên kết thúc bằng _test")
