-- The encryption key is kept outside PostgreSQL. Only one active transport exists.
CREATE TABLE smtp_settings (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    host TEXT NOT NULL DEFAULT '',
    port INTEGER NOT NULL DEFAULT 465 CHECK (port IN (465, 587, 2525)),
    mode TEXT NOT NULL DEFAULT 'tls' CHECK (mode IN ('tls','starttls')),
    username TEXT NOT NULL DEFAULT '',
    from_email TEXT NOT NULL DEFAULT '',
    from_name TEXT NOT NULL DEFAULT 'Wallitor',
    sealed_secret BYTEA
);
INSERT INTO smtp_settings DEFAULT VALUES;
