ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- A draft has never been deleted. Only a moderator's removal can be undone.
ALTER TABLE wallpapers
    ADD COLUMN deleted_at TIMESTAMPTZ,
    ADD COLUMN deleted_by BIGINT REFERENCES users(id),
    ADD CONSTRAINT consistent_removal CHECK (
        (deleted_at IS NULL) = (deleted_by IS NULL)
        AND (deleted_at IS NULL OR NOT published)
    );
