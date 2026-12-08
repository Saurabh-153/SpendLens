"""Shared by the command-line tools that write the database (import_broker, import_mf, reset_password)."""
import socket


def require_backend_stopped(port):
    """Exit if something is listening on the backend's port: two processes must not write the SQLite mirror at once."""
    with socket.socket() as s:
        s.settimeout(0.5)
        running = s.connect_ex(("127.0.0.1", port)) == 0
    if running:
        raise SystemExit(f"The backend is running on port {port}. Stop it first, then run this again.")


def owner_of_import(email=None):
    """(id, email) of the user an import is for: the one with `email`, or the first admin."""
    # imported here: the database is chosen when db.engine is imported, so envlocal.load() has to run first
    from db.engine import SessionLocal
    from db.models import User
    with SessionLocal() as s:
        q = s.query(User).filter(User.email == email.strip().lower()) if email else \
            s.query(User).filter(User.role == "admin").order_by(User.id)
        user = q.first()
        if user is None:
            raise SystemExit(f"No user {email}" if email else "No admin user yet: start the app once first")
        return user.id, user.email
