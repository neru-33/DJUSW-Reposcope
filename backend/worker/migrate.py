"""수집·계정 스키마의 마이그레이션을 적용하고 종료한다."""
import os
from types import SimpleNamespace

from .config import ingest_schema
from .db import connect, ensure_schema, migrate


def main():
    schema = ingest_schema()
    db = {key: os.environ[name] for key, name in (
        ('host', 'DB_HOST'), ('port', 'DB_PORT'), ('dbname', 'DB_NAME'),
        ('user', 'DB_USER'), ('password', 'DB_PASSWORD'), ('sslmode', 'DB_SSLMODE'))}
    with connect(SimpleNamespace(db=db, schema=schema)) as conn:
        ensure_schema(conn, schema)
        migrate(conn)


if __name__ == '__main__':
    main()
