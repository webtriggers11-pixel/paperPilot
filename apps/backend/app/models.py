"""Every table, imported in one place so migrations and foreign keys see them all."""

from app.core.database import Base
from app.modules.audit.models import AuditEvent
from app.modules.invoices.models import Invoice, InvoiceEdit
from app.modules.mailboxes.models import Mailbox, SeenMessage
from app.modules.organizations.models import Organization, Prompt, User

__all__ = [
    "AuditEvent",
    "Base",
    "Invoice",
    "InvoiceEdit",
    "Mailbox",
    "Organization",
    "Prompt",
    "SeenMessage",
    "User",
]
