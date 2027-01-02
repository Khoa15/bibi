// Lane n has its own API port, web port and database, so several lanes can run at the same time.
// Lane 1 keeps the original ports and database; lanes 2 to 4 use 8102-8104, 5202-5204 and bibi_<n>_e2e.
const raw = process.env.BIBI_E2E_LANE ?? "1";
if (!/^[1-4]$/.test(raw)) throw new Error(`BIBI_E2E_LANE phải là 1, 2, 3 hoặc 4, nhận được: ${raw}`);

export const LANE = Number(raw);
export const API_PORT = LANE === 1 ? 8001 : 8100 + LANE;
export const WEB_PORT = LANE === 1 ? 5174 : 5200 + LANE;
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
export const DB_NAME = LANE === 1 ? "bibi_e2e" : `bibi_${LANE}_e2e`;
