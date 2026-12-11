from alembic import context
from sqlalchemy import create_engine

from app.core.config import Settings
from app.models import Base

# Tests pass their own database; everything else uses the application settings.
url = context.config.attributes.get("url") or Settings().database_url.get_secret_value()

engine = create_engine(url)
with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()
