-- A built-in author has no login and cannot be claimed via a matching display name.
ALTER TABLE authors ADD COLUMN user_id BIGINT UNIQUE REFERENCES users(id);
ALTER TABLE wallpaper_versions
    ADD COLUMN notes TEXT NOT NULL DEFAULT '',
    ADD COLUMN format TEXT NOT NULL DEFAULT 'html' CHECK (format IN ('html','wallitor')),
    ADD COLUMN payload BYTEA CHECK (octet_length(payload) BETWEEN 1 AND 25165824),
    ADD COLUMN sha256 TEXT GENERATED ALWAYS AS (encode(sha256(payload), 'hex')) STORED;

-- Never fetch a potentially large payload for a catalog query.
CREATE VIEW workshop_catalog AS
SELECT w.*, v.notes, v.format, v.sha256
FROM catalog_wallpapers w
JOIN wallpaper_versions v ON v.wallpaper_id = w.id AND v.version = w.version;
