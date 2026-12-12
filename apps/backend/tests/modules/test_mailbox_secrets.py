"""Gmail connector foundations: token encryption (AC5), the key setting (AC4), addresses and the
database rules that hold them (AC3)."""

from base64 import b64encode
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import (
    KEY_INVALID,
    PREVIOUS_KEY_INVALID,
    InvalidMailboxKey,
    Settings,
    mailboxes_configured,
)
from app.core.queue import CHECK_INVOICE
from app.models import Invoice, Mailbox, SeenMessage
from app.modules.invoices.intake import (
    MAX_FILE_SIZE,
    QUEUE_FAILED,
    clean_name,
    is_pdf,
    send_check,
)
from app.modules.mailboxes.models import TRANSITIONS, normalize_address
from app.modules.mailboxes.secrets import TokenBox, TokenUnreadable, key_version
from tests.conftest import REDIS, Account, MakeMember, settings
from tests.modules.google_fake import (
    KEY,
    KEY_B64,
    PDF,
    PREVIOUS_KEY,
    PREVIOUS_KEY_B64,
    SENTINEL,
    mail_settings,
    make_mailbox,
)

# Encryption


def test_a_sealed_token_opens_again() -> None:
    box, mailbox_id = TokenBox(KEY), uuid4()
    ciphertext, version = box.seal(SENTINEL, mailbox_id)
    assert SENTINEL.encode() not in ciphertext
    assert version == key_version(KEY) and len(version) == 8
    assert box.open(ciphertext, version, mailbox_id) == (SENTINEL, False)


def test_every_seal_uses_a_new_nonce() -> None:
    box, mailbox_id = TokenBox(KEY), uuid4()
    sealed = [box.seal(SENTINEL, mailbox_id)[0] for _ in range(50)]
    assert len({ciphertext[:12] for ciphertext in sealed}) == 50
    assert len(set(sealed)) == 50


def test_a_token_opens_only_for_its_own_connector() -> None:
    box = TokenBox(KEY)
    ciphertext, version = box.seal(SENTINEL, uuid4())
    with pytest.raises(TokenUnreadable):
        box.open(ciphertext, version, uuid4())


@pytest.mark.parametrize("position", [0, 12, -1])
def test_a_changed_byte_is_refused(position: int) -> None:
    box, mailbox_id = TokenBox(KEY), uuid4()
    ciphertext, version = box.seal(SENTINEL, mailbox_id)
    tampered = bytearray(ciphertext)
    tampered[position] ^= 1
    with pytest.raises(TokenUnreadable):
        box.open(bytes(tampered), version, mailbox_id)


def test_a_token_of_the_previous_key_opens_and_asks_to_be_sealed_again() -> None:
    mailbox_id = uuid4()
    ciphertext, old_version = TokenBox(PREVIOUS_KEY).seal(SENTINEL, mailbox_id)
    box = TokenBox(KEY, previous=PREVIOUS_KEY)
    assert box.open(ciphertext, old_version, mailbox_id) == (SENTINEL, True)
    resealed, version = box.seal(SENTINEL, mailbox_id)
    assert version == box.version != old_version
    assert TokenBox(KEY).open(resealed, version, mailbox_id) == (SENTINEL, False)


@pytest.mark.parametrize(
    ("ciphertext", "version"),
    [
        (None, None),
        (b"short", "whatever"),
        # A key that is neither the current nor the previous one.
        (TokenBox(bytes(32)).seal(SENTINEL, uuid4())[0], key_version(bytes(32))),
    ],
)
def test_a_token_no_key_opens_is_unreadable(ciphertext: bytes | None, version: str | None) -> None:
    with pytest.raises(TokenUnreadable) as error:
        TokenBox(KEY, previous=PREVIOUS_KEY).open(ciphertext, version, uuid4())
    assert SENTINEL not in str(error.value)


def test_the_right_version_with_the_wrong_key_is_unreadable() -> None:
    mailbox_id = uuid4()
    ciphertext, _ = TokenBox(bytes(32)).seal(SENTINEL, mailbox_id)
    with pytest.raises(TokenUnreadable):
        TokenBox(KEY).open(ciphertext, key_version(KEY), mailbox_id)


def test_the_box_never_shows_its_keys() -> None:
    box = TokenBox(KEY, previous=PREVIOUS_KEY)
    assert KEY.hex() not in repr(box) and str(KEY) not in repr(box)


# The key setting


def _settings(**changes: object) -> Settings:
    return Settings(
        database_url="postgresql+psycopg://u:p@h/d",
        redis_url="redis://h",
        rabbitmq_url="amqp://h",
        allowed_origins=[],
        **changes,
    )


@pytest.mark.parametrize(
    "bad_key",
    [
        b64encode(b"SENTINELKEY-sixteen").decode(),  # base64, but not 32 bytes
        b64encode(b"SENTINELKEY" * 4).decode(),  # 44 bytes
        "SENTINELKEY not base64 at all!!",
    ],
)
@pytest.mark.parametrize(
    ("field", "message"),
    [("mailbox_key", KEY_INVALID), ("mailbox_key_previous", PREVIOUS_KEY_INVALID)],
)
def test_a_bad_key_stops_startup_without_showing_it(field: str, message: str, bad_key: str) -> None:
    with pytest.raises(InvalidMailboxKey) as error:
        _settings(**{field: bad_key})
    assert str(error.value) == message
    assert error.value.args == (message,)
    # Nothing underneath that could repeat the key (pydantic's errors() would: see config.py).
    assert error.value.__cause__ is None
    assert error.value.__context__ is None or error.value.__suppress_context__
    assert not isinstance(error.value, ValidationError)


def test_a_bad_key_from_the_environment_is_not_shown(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in {
        "DATABASE_URL": "postgresql+psycopg://u:p@h/d",
        "REDIS_URL": "redis://h",
        "RABBITMQ_URL": "amqp://h",
        "ALLOWED_ORIGINS": "[]",
        "MAILBOX_KEY": "SENTINELKEY",
    }.items():
        monkeypatch.setenv(f"PAPERPILOT_{name}", value)
    with pytest.raises(InvalidMailboxKey, match=r"^PAPERPILOT_MAILBOX_KEY must be 32") as error:
        Settings()  # type: ignore[call-arg]
    assert "SENTINELKEY" not in str(error.value) + repr(error.value)


def test_other_settings_errors_do_not_repeat_their_input() -> None:
    with pytest.raises(ValidationError) as error:
        _settings(mailbox_check_seconds="SENTINEL-not-a-number")
    assert "SENTINEL" not in str(error.value)


def test_a_good_key_is_accepted() -> None:
    configured = _settings(mailbox_key=KEY_B64, mailbox_key_previous=PREVIOUS_KEY_B64)
    assert configured.mailbox_key is not None
    assert configured.mailbox_key.get_secret_value() == KEY_B64


def test_email_import_needs_the_client_the_redirect_and_the_key() -> None:
    complete = {
        "google_client_id": "id",
        "google_client_secret": "secret",
        "google_redirect_uri": "http://localhost:3100/admin/mailboxes/return",
        "mailbox_key": KEY_B64,
    }
    assert mailboxes_configured(_settings(**complete))
    assert not mailboxes_configured(_settings())
    for name in complete:
        assert not mailboxes_configured(_settings(**{**complete, name: None}))
        # Compose passes an unset variable as an empty string.
        assert not mailboxes_configured(_settings(**{**complete, name: ""}))


def test_the_box_comes_from_the_settings() -> None:
    assert TokenBox.from_settings(_settings()) is None
    box = TokenBox.from_settings(
        _settings(mailbox_key=KEY_B64, mailbox_key_previous=PREVIOUS_KEY_B64)
    )
    assert box is not None and box.version == key_version(KEY)
    ciphertext, version = TokenBox(PREVIOUS_KEY).seal(SENTINEL, mailbox_id := uuid4())
    assert box.open(ciphertext, version, mailbox_id) == (SENTINEL, True)


def test_settings_never_show_the_mail_secrets(database_url: str) -> None:
    configured = mail_settings(settings(database_url, REDIS))
    assert "fake-client-secret" not in repr(configured) and KEY_B64 not in repr(configured)
    assert "secret" not in repr(configured)


# Addresses and the transition table


@pytest.mark.parametrize(
    ("given", "held"),
    [
        ("Invoices@Gmail.com", "invoices@gmail.com"),
        ("  billing@googlemail.com ", "billing@gmail.com"),
        ("first.last+invoices@GoogleMail.COM", "first.last+invoices@gmail.com"),
        ("a.b+c@company.example", "a.b+c@company.example"),
    ],
)
def test_addresses_are_compared_lowercased_with_googlemail_as_gmail(given: str, held: str) -> None:
    assert normalize_address(given) == held


@pytest.mark.parametrize("given", ["", "no-at-sign", "@gmail.com", "someone@"])
def test_something_that_is_no_address_is_refused(given: str) -> None:
    with pytest.raises(ValueError, match="not an email address"):
        normalize_address(given)


def test_the_transitions_follow_the_spec() -> None:
    assert TRANSITIONS == {
        "active": {"paused", "disconnected"},
        "paused": {"active", "disconnected"},
        "needs_reconnect": {"disconnected"},
        "disconnected": set(),
    }


def test_needing_sign_in_again_erases_the_token(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member = make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    mailbox.mark_needs_reconnect()
    db.commit()
    db.refresh(mailbox)
    assert (mailbox.status, mailbox.token_ciphertext, mailbox.key_version) == (
        "needs_reconnect",
        None,
        None,
    )
    assert mailbox.last_error == "Connect this mailbox again."
    assert "SENTINEL" not in repr(mailbox)


# The database's rules


def test_a_live_address_belongs_to_one_connector(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    first, second = make_member(), make_member()
    make_mailbox(db, first.organization_id, admin.user_id, email="shared@gmail.com")
    with pytest.raises(IntegrityError, match="uq_mailboxes_email_live"):
        make_mailbox(db, second.organization_id, admin.user_id, email="shared@gmail.com")
    db.rollback()


def test_a_disconnected_connector_frees_its_address(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    first, second = make_member(), make_member()
    old = make_mailbox(db, first.organization_id, admin.user_id, email="moved@gmail.com")
    old.status = "disconnected"
    old.erase_token()
    db.commit()
    make_mailbox(db, second.organization_id, admin.user_id, email="moved@gmail.com")
    assert db.query(Mailbox).filter_by(email="moved@gmail.com").count() == 2


def test_one_organization_may_have_several_connectors(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member = make_member()
    for _ in range(3):
        make_mailbox(db, member.organization_id, admin.user_id)
    assert db.query(Mailbox).filter_by(organization_id=member.organization_id).count() == 3


@pytest.mark.parametrize("status", ["active", "paused"])
def test_a_running_connector_must_have_a_token(
    db: Session, make_member: MakeMember, admin: Account, status: str
) -> None:
    member = make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id, status=status)
    with pytest.raises(IntegrityError, match="ck_mailboxes_token_while_running"):
        db.execute(update(Mailbox).where(Mailbox.id == mailbox.id).values(token_ciphertext=None))
    db.rollback()


@pytest.mark.parametrize("status", ["needs_reconnect", "disconnected"])
def test_a_stopped_connector_keeps_no_token(
    db: Session, make_member: MakeMember, admin: Account, status: str
) -> None:
    member = make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id, status=status)
    assert mailbox.token_ciphertext is None
    with pytest.raises(IntegrityError, match="ck_mailboxes_token_while_running"):
        db.execute(
            update(Mailbox).where(Mailbox.id == mailbox.id).values(token_ciphertext=b"x" * 40)
        )
    db.rollback()


def test_addresses_are_stored_lowercase(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member = make_member()
    with pytest.raises(IntegrityError, match="ck_mailboxes_email_lowercase"):
        make_mailbox(db, member.organization_id, admin.user_id, email="Upper@gmail.com")
    db.rollback()


def test_a_filter_has_at_most_200_characters(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member = make_member()
    make_mailbox(db, member.organization_id, admin.user_id, filter="x" * 200)
    with pytest.raises(IntegrityError, match="ck_mailboxes_filter_length"):
        make_mailbox(db, member.organization_id, admin.user_id, filter="x" * 201)
    db.rollback()


def test_a_message_is_seen_once_per_connector(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member = make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    other = make_mailbox(db, member.organization_id, admin.user_id)
    db.add_all(
        [
            SeenMessage(mailbox_id=mailbox.id, gmail_message_id="m1"),
            SeenMessage(mailbox_id=other.id, gmail_message_id="m1"),
        ]
    )
    db.commit()
    db.add(SeenMessage(mailbox_id=mailbox.id, gmail_message_id="m1"))
    with pytest.raises(IntegrityError, match="uq_mail_seen_messages_mailbox_id_gmail_message_id"):
        db.commit()
    db.rollback()


def _invoice(member: Account, admin: Account, **fields: object) -> Invoice:
    return Invoice(
        organization_id=member.organization_id,
        uploaded_by=admin.user_id,
        file_name="a.pdf",
        file_size=10,
        **fields,
    )


def test_the_same_bytes_are_imported_once_per_organization(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member, other = make_member(), make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    elsewhere = make_mailbox(db, other.organization_id, admin.user_id)
    digest = b"\x01" * 32
    db.add_all(
        [
            _invoice(member, admin, mailbox_id=mailbox.id, content_sha256=digest),
            # Another organization may import the same file.
            _invoice(other, admin, mailbox_id=elsewhere.id, content_sha256=digest),
            # Uploads are not deduplicated.
            _invoice(member, admin),
            _invoice(member, admin),
        ]
    )
    db.commit()
    db.add(_invoice(member, admin, mailbox_id=mailbox.id, content_sha256=digest))
    with pytest.raises(IntegrityError, match="uq_invoices_organization_id_content_sha256"):
        db.commit()
    db.rollback()


@pytest.mark.parametrize("missing", ["mailbox_id", "content_sha256"])
def test_an_imported_invoice_has_its_connector_and_digest(
    db: Session, make_member: MakeMember, admin: Account, missing: str
) -> None:
    member = make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    fields = {"mailbox_id": mailbox.id, "content_sha256": b"\x02" * 32}
    del fields[missing]
    db.add(_invoice(member, admin, **fields))
    with pytest.raises(IntegrityError, match="ck_invoices_imported_has_sha256"):
        db.commit()
    db.rollback()


def test_an_invoice_knows_where_it_came_from(
    db: Session, make_member: MakeMember, admin: Account
) -> None:
    member = make_member()
    mailbox = make_mailbox(db, member.organization_id, admin.user_id)
    imported = _invoice(
        member,
        admin,
        mailbox_id=mailbox.id,
        content_sha256=b"\x03" * 32,
        email_sender="Kaveri <billing@kaveri.test>",
        email_subject="Invoice 0912",
    )
    uploaded = _invoice(member, admin)
    db.add_all([imported, uploaded])
    db.commit()
    assert (imported.source, uploaded.source) == ("email", "upload")
    assert uploaded.email_sender is uploaded.email_subject is None
    assert imported.created_at <= datetime.now(UTC)


# The shared intake the importer uses (AC10); the upload's own tests cover the upload path.


def test_a_name_is_the_base_name_without_control_characters() -> None:
    assert clean_name("../../etc/\x00pass\nwd.pdf", limit=255) == "passwd.pdf"
    assert clean_name("C:\\Users\\a\\invoice 7.pdf") == "invoice 7.pdf"
    assert clean_name("", limit=255) == clean_name(None) == "invoice.pdf"
    long = "x" * 300 + ".pdf"
    assert len(clean_name(long)) == 200 and len(clean_name(long, limit=255)) == 255


def test_only_pdf_content_counts() -> None:
    assert is_pdf(PDF)
    assert is_pdf(b"junk before " + PDF)
    assert not is_pdf(b"x" * 1024 + PDF)
    assert not is_pdf(b"PK\x03\x04 a zip named invoice.pdf")
    assert MAX_FILE_SIZE == 10 * 1024 * 1024


def test_the_check_job_is_the_one_uploads_send() -> None:
    sent: list[tuple[str, tuple]] = []

    class Queue:
        def send_task(self, name: str, args: tuple) -> None:
            sent.append((name, args))

    invoice_id = uuid4()
    send_check(Queue(), invoice_id, 2, "request-1")
    assert sent == [(CHECK_INVOICE, (str(invoice_id), 2, "request-1"))]
    assert QUEUE_FAILED == "The invoice could not be queued. Please try again."
