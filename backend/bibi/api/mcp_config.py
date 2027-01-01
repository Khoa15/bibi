import json
import shutil
from pathlib import Path

from fastapi import APIRouter

from bibi.schemas import McpConfigOut

BACKEND_DIR = Path(__file__).resolve().parents[2]

router = APIRouter(tags=["mcp"])


@router.get(
    "/api/mcp-config",
    response_model=McpConfigOut,
    operation_id="getMcpConfig",
    summary="Lấy cấu hình để Claude kết nối MCP của Bibi",
)
def get_mcp_config() -> McpConfigOut:
    command = shutil.which("uv") or "uv"
    args = ["--directory", str(BACKEND_DIR), "run", "python", "-m", "bibi.mcp_server"]
    json_text = json.dumps(
        {"mcpServers": {"bibi": {"command": command, "args": args}}},
        ensure_ascii=False,
        indent=2,
    )
    return McpConfigOut(command=command, args=args, json_text=json_text)
