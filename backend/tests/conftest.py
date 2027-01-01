import atexit
import os
import shutil
import tempfile

os.environ["BIBI_DB_NAME"] = "bibi_test"
# Media files written by tests go to a fresh temp dir, removed when the run ends.
STORAGE_DIR = tempfile.mkdtemp(prefix="bibi-test-storage-")
os.environ["BIBI_STORAGE_DIR"] = STORAGE_DIR
atexit.register(shutil.rmtree, STORAGE_DIR, ignore_errors=True)

from bibi.config import get_settings  # noqa: E402

if not get_settings().db_name.endswith("_test"):
    raise RuntimeError("Test chỉ chạy trên database có tên kết thúc bằng _test")
