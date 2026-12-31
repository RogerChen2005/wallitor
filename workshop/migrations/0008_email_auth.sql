-- Legacy accounts and server-created administrators may bind an address after login.
ALTER TABLE users ADD COLUMN email TEXT;
CREATE UNIQUE INDEX users_email ON users (email) WHERE email IS NOT NULL;

-- Keep unverified recipients out of the user table and never store the plaintext code.
CREATE TABLE email_challenges (
    address_hash BYTEA NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('register', 'reset', 'bind')),
    user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    PRIMARY KEY (address_hash, purpose)
);
CREATE INDEX email_challenges_expiry ON email_challenges (issued_at);
