#!/usr/bin/env python3
"""
WAL-safe online SQLite backup helper with optional telemetry/log table pruning.
Preserves 100% of schema, indexes, triggers, and configuration/account tables
while producing a self-contained single-file snapshot with zero WAL sidecars.
"""

import argparse
import json
import os
import pathlib
import sqlite3
import sys

SQLITE_MAGIC = b"SQLite format 3\x00"


def validate_sqlite_file(src_path: str) -> int:
    """Validate existence and SQLite file header, returning byte length."""
    if not os.path.isfile(src_path):
        raise FileNotFoundError(f"Source SQLite database not found: {src_path}")
    size_bytes = os.path.getsize(src_path)
    if size_bytes < len(SQLITE_MAGIC):
        raise ValueError(f"Source file is too small to be a SQLite database: {src_path}")
    with open(src_path, "rb") as fh:
        header = fh.read(len(SQLITE_MAGIC))
    if header != SQLITE_MAGIC:
        raise ValueError(f"Source file does not have a valid SQLite header: {src_path}")
    return size_bytes


def open_source_readonly(src_path: str) -> sqlite3.Connection:
    """Open SQLite source safely in read-only mode with WAL fallback."""
    uri = pathlib.Path(os.path.abspath(src_path)).as_uri() + "?mode=ro"
    try:
        conn = sqlite3.connect(uri, uri=True, timeout=30.0)
        conn.execute("SELECT 1 FROM sqlite_master LIMIT 1;").fetchone()
        return conn
    except sqlite3.OperationalError:
        conn = sqlite3.connect(src_path, timeout=30.0)
        conn.execute("PRAGMA query_only = ON;")
        return conn


def remove_sidecars(db_path: str) -> None:
    """Remove lingering -wal, -shm, or -journal sidecar files if present."""
    for suffix in ("-wal", "-shm", "-journal"):
        sidecar = db_path + suffix
        if os.path.exists(sidecar):
            try:
                os.remove(sidecar)
            except OSError:
                pass


def slim_backup(
    src_path: str,
    dest_path: str,
    prune_tables: list[str],
    prune_kv: list[str] | None = None,
) -> dict:
    """Perform an atomic WAL-consistent online backup and optional table/KV pruning."""
    src_bytes = validate_sqlite_file(src_path)
    dest_abs = os.path.abspath(dest_path)
    dest_parent = os.path.dirname(dest_abs)
    if dest_parent:
        os.makedirs(dest_parent, exist_ok=True)

    tmp_path = f"{dest_abs}.tmp.{os.getpid()}"
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    remove_sidecars(tmp_path)

    pruned_counts: dict[str, int] = {}
    src_conn: sqlite3.Connection | None = None
    dest_conn: sqlite3.Connection | None = None

    try:
        src_conn = open_source_readonly(src_path)
        dest_conn = sqlite3.connect(tmp_path, timeout=30.0)
        src_conn.backup(dest_conn, pages=1024, sleep=0.01)
        src_conn.close()
        src_conn = None

        existing_tables = {
            row[0]
            for row in dest_conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table';"
            ).fetchall()
        }

        seen: set[str] = set()
        unique_prune = []
        for tbl in prune_tables:
            if tbl and tbl not in seen:
                seen.add(tbl)
                unique_prune.append(tbl)

        seen_kv: set[str] = set()
        unique_kv = []
        for spec in (prune_kv or []):
            if spec and spec not in seen_kv:
                seen_kv.add(spec)
                unique_kv.append(spec)

        if unique_prune or unique_kv:
            dest_conn.execute("PRAGMA foreign_keys = OFF;")
            for tbl in unique_prune:
                if tbl not in existing_tables:
                    continue
                safe_name = tbl.replace("]", "]]")
                cur = dest_conn.execute(f"DELETE FROM [{safe_name}];")
                pruned_counts[tbl] = cur.rowcount if cur.rowcount is not None and cur.rowcount >= 0 else 0

            for spec in unique_kv:
                parts = spec.split(":", 2)
                if len(parts) != 3:
                    raise ValueError(f"Invalid --prune-kv specification '{spec}' (expected table:column:value)")
                tbl, col, val = parts
                if tbl not in existing_tables:
                    continue
                safe_tbl = tbl.replace("]", "]]")
                valid_cols = {
                    row[1]
                    for row in dest_conn.execute(f"PRAGMA table_info([{safe_tbl}]);").fetchall()
                }
                if col not in valid_cols:
                    continue
                safe_col = col.replace("]", "]]")
                cur = dest_conn.execute(f"DELETE FROM [{safe_tbl}] WHERE [{safe_col}] = ?;", (val,))
                pruned_counts[f"{tbl}.{col}={val}"] = (
                    cur.rowcount if cur.rowcount is not None and cur.rowcount >= 0 else 0
                )

            dest_conn.commit()
            dest_conn.execute("PRAGMA journal_mode = DELETE;")
            dest_conn.execute("VACUUM;")
        else:
            dest_conn.commit()
            dest_conn.execute("PRAGMA journal_mode = DELETE;")

        integrity_row = dest_conn.execute("PRAGMA integrity_check;").fetchone()
        if not integrity_row or integrity_row[0] != "ok":
            raise RuntimeError(f"SQLite integrity check failed: {integrity_row}")

        dest_conn.close()
        dest_conn = None

        remove_sidecars(tmp_path)
        remove_sidecars(dest_abs)
        os.replace(tmp_path, dest_abs)
    except Exception:
        if src_conn is not None:
            try:
                src_conn.close()
            except sqlite3.Error:
                pass
        if dest_conn is not None:
            try:
                dest_conn.close()
            except sqlite3.Error:
                pass
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        remove_sidecars(tmp_path)
        raise

    return {
        "srcBytes": src_bytes,
        "destBytes": os.path.getsize(dest_abs),
        "prunedCounts": pruned_counts,
        "integrity": "ok",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="WAL-safe SQLite online backup & log slimmer")
    parser.add_argument("--src", required=True, help="Source SQLite database path")
    parser.add_argument("--dest", required=True, help="Destination SQLite snapshot path")
    parser.add_argument(
        "--prune-table",
        action="append",
        default=[],
        help="Table name whose rows should be cleared on the staged snapshot (schema kept)",
    )
    parser.add_argument(
        "--prune-kv",
        action="append",
        default=[],
        help="Key-value rows to delete in format table:column:value",
    )
    parser.add_argument("--json", action="store_true", help="Print JSON summary to stdout")
    args = parser.parse_args()

    result = slim_backup(args.src, args.dest, args.prune_table, args.prune_kv)
    if args.json:
        print(json.dumps(result))
    else:
        print(
            f"[sqlite-slim-backup] {result['srcBytes']} -> {result['destBytes']} bytes "
            f"(integrity={result['integrity']})"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
