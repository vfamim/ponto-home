#!/usr/bin/env python3
"""Read-only Ponto Home observability client for Jaime/Hermes.

This script intentionally does not accept raw SQL. It calls only whitelisted
Supabase PostgREST/RPC endpoints created by migration 008.

Required env vars:
  PONTO_HOME_SUPABASE_URL        e.g. https://xxxx.supabase.co
  PONTO_HOME_SUPABASE_ANON_KEY   public anon key

Auth options, in priority order:
  PONTO_HOME_SUPABASE_JWT            authenticated boss JWT
  PONTO_HOME_SUPABASE_REFRESH_TOKEN  refresh token used to mint a fresh JWT

Usage examples:
  python scripts/jaime/ponto_home_observer.py attendance --start 2026-06-01 --end 2026-06-30
  python scripts/jaime/ponto_home_observer.py overtime --start 2026-06-01 --end 2026-06-30
  python scripts/jaime/ponto_home_observer.py inconsistent --start 2026-06-01 --end 2026-06-30
  python scripts/jaime/ponto_home_observer.py workers
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


class ConfigError(RuntimeError):
    pass


def env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise ConfigError(f"Missing required env var: {name}")
    return value


_ACCESS_TOKEN_CACHE: str | None = None


def _refresh_token_env_file() -> Path | None:
    explicit = os.getenv("PONTO_HOME_SUPABASE_ENV_FILE", "").strip()
    if explicit:
        return Path(explicit).expanduser()
    hermes_home = os.getenv("HERMES_HOME", "").strip()
    if hermes_home:
        candidate = Path(hermes_home).expanduser() / ".env"
        if candidate.exists():
            return candidate
    return None


def _persist_rotated_refresh_token(old_token: str, new_token: str | None) -> None:
    """Persist Supabase's rotated refresh token so the next invocation works.

    Supabase refresh tokens are rotated. If we keep using the same refresh token
    from .env, a later process can fail with "Refresh token is not valid".
    """
    if not new_token or new_token == old_token:
        return
    env_file = _refresh_token_env_file()
    if not env_file or not env_file.exists():
        os.environ["PONTO_HOME_SUPABASE_REFRESH_TOKEN"] = new_token
        return

    lines = env_file.read_text(errors="ignore").splitlines()
    replaced = False
    out: list[str] = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("PONTO_HOME_SUPABASE_REFRESH_TOKEN="):
            out.append(f"PONTO_HOME_SUPABASE_REFRESH_TOKEN={new_token}")
            replaced = True
        else:
            out.append(line)
    if not replaced:
        if out and out[-1].strip():
            out.append("")
        out.append(f"PONTO_HOME_SUPABASE_REFRESH_TOKEN={new_token}")

    tmp = env_file.with_suffix(env_file.suffix + ".tmp")
    tmp.write_text("\n".join(out).rstrip() + "\n")
    tmp.chmod(0o600)
    tmp.replace(env_file)
    os.environ["PONTO_HOME_SUPABASE_REFRESH_TOKEN"] = new_token


def mint_jwt_from_refresh_token() -> str | None:
    refresh_token = os.getenv("PONTO_HOME_SUPABASE_REFRESH_TOKEN", "").strip()
    if not refresh_token:
        return None
    base = env("PONTO_HOME_SUPABASE_URL").rstrip("/")
    anon_key = env("PONTO_HOME_SUPABASE_ANON_KEY")
    url = f"{base}/auth/v1/token?grant_type=refresh_token"
    payload = json.dumps({"refresh_token": refresh_token}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "apikey": anon_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            token = data.get("access_token")
            if not token:
                raise RuntimeError(f"Supabase refresh response missing access_token: {data}")
            _persist_rotated_refresh_token(refresh_token, data.get("refresh_token"))
            return token
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"Supabase auth refresh HTTP {exc.code}: {detail}") from exc


def access_token() -> str:
    global _ACCESS_TOKEN_CACHE
    jwt = os.getenv("PONTO_HOME_SUPABASE_JWT", "").strip()
    if jwt:
        return jwt
    if _ACCESS_TOKEN_CACHE:
        return _ACCESS_TOKEN_CACHE
    refreshed = mint_jwt_from_refresh_token()
    if refreshed:
        _ACCESS_TOKEN_CACHE = refreshed
        return refreshed
    raise ConfigError("Missing auth: set PONTO_HOME_SUPABASE_JWT or PONTO_HOME_SUPABASE_REFRESH_TOKEN")


def supabase_headers() -> dict[str, str]:
    anon_key = env("PONTO_HOME_SUPABASE_ANON_KEY")
    return {
        "apikey": anon_key,
        "Authorization": f"Bearer {access_token()}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }


def request_json(method: str, path: str, body: dict[str, Any] | None = None, query: dict[str, str] | None = None) -> Any:
    base = env("PONTO_HOME_SUPABASE_URL").rstrip("/")
    qs = ""
    if query:
        qs = "?" + urllib.parse.urlencode(query)
    url = f"{base}{path}{qs}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers=supabase_headers())
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"Supabase HTTP {exc.code}: {detail}") from exc


def rpc_attendance(args: argparse.Namespace, *, overtime: bool = False, inconsistent: bool = False) -> Any:
    body: dict[str, Any] = {
        "p_start_date": args.start,
        "p_end_date": args.end,
        "p_worker_id": args.worker_id,
        "p_only_overtime": overtime,
        "p_only_inconsistent": inconsistent,
    }
    return request_json("POST", "/rest/v1/rpc/jaime_attendance_report", body=body)


def workers(_: argparse.Namespace) -> Any:
    query = {
        "select": "worker_id,worker_name,active,created_at,updated_at",
        "order": "worker_name.asc",
    }
    return request_json("GET", "/rest/v1/jaime_worker_observability", query=query)


def summarize(rows: list[dict[str, Any]], mode: str) -> dict[str, Any]:
    total_overtime = sum(int(r.get("overtime_minutes") or 0) for r in rows)
    inconsistent = [r for r in rows if r.get("consistency_status") != "ok"]
    by_worker: dict[str, dict[str, Any]] = {}
    for row in rows:
        key = row.get("worker_id") or "unknown"
        item = by_worker.setdefault(
            key,
            {
                "worker_id": key,
                "worker_name": row.get("worker_name"),
                "days": 0,
                "overtime_minutes": 0,
                "inconsistent_days": 0,
                "dates_with_overtime": [],
                "dates_inconsistent": [],
            },
        )
        item["days"] += 1
        overtime_minutes = int(row.get("overtime_minutes") or 0)
        item["overtime_minutes"] += overtime_minutes
        if overtime_minutes > 0:
            item["dates_with_overtime"].append({
                "date": row.get("log_date"),
                "overtime_minutes": overtime_minutes,
                "worked_minutes": row.get("worked_minutes"),
                "first_clock_in": row.get("first_clock_in"),
                "last_clock_out": row.get("last_clock_out"),
            })
        if row.get("consistency_status") != "ok":
            item["inconsistent_days"] += 1
            item["dates_inconsistent"].append({
                "date": row.get("log_date"),
                "status": row.get("consistency_status"),
            })
    return {
        "mode": mode,
        "row_count": len(rows),
        "total_overtime_minutes": total_overtime,
        "inconsistent_day_count": len(inconsistent),
        "by_worker": list(by_worker.values()),
        "rows": rows,
    }


def get_boss_id_from_jwt(jwt_token: str) -> str:
    parts = jwt_token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWT format")
    payload_b64 = parts[1]
    payload_b64 += "=" * ((4 - len(payload_b64) % 4) % 4)
    import base64
    payload_json = base64.urlsafe_b64decode(payload_b64).decode("utf-8")
    payload = json.loads(payload_json)
    return payload["sub"]


def justify_absence(args: argparse.Namespace) -> Any:
    jwt = access_token()
    boss_id = get_boss_id_from_jwt(jwt)
    body = {
        "worker_id": args.worker_id,
        "boss_id": boss_id,
        "absence_date": args.date,
        "reason": args.reason
    }
    query = {"on_conflict": "worker_id,absence_date"}
    
    # We need to manually inject Prefer header for upsert
    base = env("PONTO_HOME_SUPABASE_URL").rstrip("/")
    qs = "?on_conflict=worker_id,absence_date"
    url = f"{base}/rest/v1/justifications{qs}"
    data = json.dumps(body).encode("utf-8")
    
    headers = supabase_headers()
    headers["Prefer"] = "resolution=merge-duplicates"
    
    req = urllib.request.Request(url, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {"success": True}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"Supabase HTTP {exc.code}: {detail}") from exc


def list_justifications(args: argparse.Namespace) -> Any:
    query = {
        "select": "id,worker_id,absence_date,reason,created_at",
        "order": "absence_date.desc",
    }
    if args.worker_id:
        query["worker_id"] = f"eq.{args.worker_id}"
    return request_json("GET", "/rest/v1/justifications", query=query)


def main() -> int:
    parser = argparse.ArgumentParser(description="Ponto Home read-only observability for Jaime")
    sub = parser.add_subparsers(dest="command", required=True)

    def add_range(p: argparse.ArgumentParser) -> None:
        p.add_argument("--start", required=True, help="Start date YYYY-MM-DD")
        p.add_argument("--end", required=True, help="End date YYYY-MM-DD")
        p.add_argument("--worker-id", default=None, help="Optional worker UUID")
        p.add_argument("--raw", action="store_true", help="Return raw rows only")

    add_range(sub.add_parser("attendance", help="Daily attendance report"))
    add_range(sub.add_parser("overtime", help="Only days with overtime"))
    add_range(sub.add_parser("inconsistent", help="Only inconsistent days"))
    sub.add_parser("workers", help="Safe worker list without PIN/phone/photo path")
    
    # Justification commands
    p_justify = sub.add_parser("justify", help="Create or update an absence justification")
    p_justify.add_argument("--worker-id", required=True, help="Worker UUID")
    p_justify.add_argument("--date", required=True, help="Absence date YYYY-MM-DD")
    p_justify.add_argument("--reason", required=True, help="Justification reason")

    p_justifications = sub.add_parser("justifications", help="List absence justifications")
    p_justifications.add_argument("--worker-id", default=None, help="Optional worker UUID filter")

    args = parser.parse_args()
    try:
        if args.command == "workers":
            result = workers(args)
        elif args.command == "attendance":
            rows = rpc_attendance(args)
            result = rows if args.raw else summarize(rows, "attendance")
        elif args.command == "overtime":
            rows = rpc_attendance(args, overtime=True)
            result = rows if args.raw else summarize(rows, "overtime")
        elif args.command == "inconsistent":
            rows = rpc_attendance(args, inconsistent=True)
            result = rows if args.raw else summarize(rows, "inconsistent")
        elif args.command == "justify":
            result = justify_absence(args)
        elif args.command == "justifications":
            result = list_justifications(args)
        else:  # pragma: no cover
            raise ConfigError(f"Unknown command: {args.command}")
        print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
        return 0
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
