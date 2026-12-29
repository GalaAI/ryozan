"""
Stored file model: an upload kept in the studio's own database.

Used only when the install has no object storage (see app.services.studio_files),
so a new studio can take photos and waivers on day one with nothing to connect.
"""

from datetime import UTC, datetime

from sqlalchemy import DateTime, Integer, LargeBinary, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class StoredFile(Base):
    __tablename__ = "ryozan_stored_files"

    key: Mapped[str] = mapped_column(String(512), primary_key=True)
    mime_type: Mapped[str] = mapped_column(String(127), nullable=False)
    content: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC), server_default=func.now()
    )
