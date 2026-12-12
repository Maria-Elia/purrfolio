from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from purrfolio.db import Base


class TranslationUsage(Base):
    """Characters sent to the translation provider per month, against the operator's cap."""

    __tablename__ = "translation_usage"

    month: Mapped[str] = mapped_column(String(7), primary_key=True)  # "2026-12"
    characters: Mapped[int] = mapped_column(default=0)
    # The operator heard that the cap was reached this month.
    cap_notified: Mapped[bool] = mapped_column(default=False)
