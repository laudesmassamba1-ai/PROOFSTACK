#!/usr/bin/env python3
"""Transforme un export D1 (wrangler d1 export) en base SQLite pour le serveur du VPS.

    python3 -I tooling/scripts/d1-vers-vps.py export.sql proofcore.db

Les migrations déjà passées sur D1 sont reprises, pour que le serveur ne les rejoue pas.
S'arrête si la base obtenue n'a pas exactement les lignes de l'export.
"""
import os
import re
import sqlite3
import sys

source, target = sys.argv[1], sys.argv[2]
if os.path.exists(target):
    sys.exit(f"{target} existe déjà : rien n'est écrasé.")
sql = open(source, encoding="utf-8").read()
base = sqlite3.connect(target)
base.executescript(sql)
base.execute("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
base.execute("INSERT OR IGNORE INTO schema_migrations SELECT name, applied_at FROM d1_migrations")
base.commit()

expected: dict[str, int] = {}
for table in re.findall(r'^INSERT INTO "([^"]+)"', sql, re.M):
    expected[table] = expected.get(table, 0) + 1
for table, lines in expected.items():
    if table == "sqlite_sequence":
        continue
    found = base.execute(f'SELECT count(*) FROM "{table}"').fetchone()[0]
    if found != lines:
        sys.exit(f"{table} : {found} lignes au lieu de {lines}.")
if base.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
    sys.exit("La base obtenue n'est pas intègre.")
if base.execute("PRAGMA foreign_key_check").fetchall():
    sys.exit("Des lignes pointent vers des lignes absentes.")
base.execute("PRAGMA journal_mode = WAL")
base.close()
print(f"{len(expected)} tables, {sum(expected.values())} lignes : identiques à l'export.")
