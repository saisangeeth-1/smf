from __future__ import annotations

import argparse
import asyncio
import getpass
import sys
from typing import Sequence

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import create_db_engine, create_session_factory
from app.models.fleet import AdminUser


async def provision_admin(
    *,
    username: str,
    password: str | None = None,
    deactivate: bool = False,
) -> int:
    """Create or update an administrator account explicitly."""
    cleaned_username = username.strip()
    if not cleaned_username:
        raise ValueError("Username must not be empty.")

    settings = get_settings()
    engine = create_db_engine(settings)
    session_factory = create_session_factory(engine)
    try:
        async with session_factory() as session:
            existing = (
                await session.execute(
                    select(AdminUser).where(AdminUser.username == cleaned_username)
                )
            ).scalar_one_or_none()

            if deactivate:
                if existing is None:
                    raise ValueError(f"Admin user '{cleaned_username}' does not exist.")
                existing.is_active = False
                existing.token_version += 1
                await session.commit()
                print(f"Deactivated admin user '{cleaned_username}' and revoked active sessions.")
                return 0

            if password is None:
                pw1 = getpass.getpass(f"Password for '{cleaned_username}': ")
                pw2 = getpass.getpass("Confirm password: ")
                if pw1 != pw2:
                    raise ValueError("Passwords do not match.")
                password = pw1

            password_hash = hash_password(password)

            if existing is None:
                user = AdminUser(
                    username=cleaned_username,
                    password_hash=password_hash,
                    is_active=True,
                    token_version=1,
                )
                session.add(user)
                await session.commit()
                print(f"Created admin user '{cleaned_username}'.")
            else:
                existing.password_hash = password_hash
                existing.is_active = True
                existing.token_version += 1
                await session.commit()
                print(f"Updated password and reactivated admin user '{cleaned_username}'.")
        return 0
    finally:
        await engine.dispose()


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Provision or update an SJIT Smart Fleet administrator account.",
    )
    parser.add_argument("--username", required=True, help="Administrator username")
    parser.add_argument(
        "--password",
        default=None,
        help="Administrator password (omit to enter interactively; never hardcode in repo)",
    )
    parser.add_argument(
        "--deactivate",
        action="store_true",
        help="Deactivate the administrator and revoke all active sessions",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        return asyncio.run(
            provision_admin(
                username=args.username,
                password=args.password,
                deactivate=args.deactivate,
            )
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
