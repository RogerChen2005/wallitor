CREATE TABLE authors (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL CHECK (btrim(name) <> '')
);

CREATE TABLE wallpapers (
    id UUID PRIMARY KEY,
    author_id UUID NOT NULL REFERENCES authors(id),
    title_zh TEXT NOT NULL,
    title_en TEXT NOT NULL,
    description_zh TEXT NOT NULL,
    description_en TEXT NOT NULL,
    cover_key TEXT NOT NULL CHECK (cover_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
    media_type TEXT NOT NULL CHECK (media_type IN ('html', 'video')),
    tags_zh TEXT[] NOT NULL DEFAULT '{}',
    tags_en TEXT[] NOT NULL DEFAULT '{}',
    published BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE wallpaper_versions (
    wallpaper_id UUID NOT NULL REFERENCES wallpapers(id),
    version TEXT NOT NULL,
    min_app_version TEXT NOT NULL,
    permissions TEXT[] NOT NULL DEFAULT '{}',
    published_at TIMESTAMPTZ,
    PRIMARY KEY (wallpaper_id, version)
);

CREATE INDEX versions_by_publication
    ON wallpaper_versions (wallpaper_id, published_at DESC, version DESC)
    WHERE published_at IS NOT NULL;

-- Both queries must see the same public version, including when a newer draft exists.
CREATE VIEW published_wallpapers AS
SELECT w.id, w.title_zh, w.title_en, w.description_zh, w.description_en,
       w.cover_key, w.media_type, w.tags_zh, w.tags_en, a.name AS author,
       v.version, v.min_app_version, v.permissions
FROM wallpapers w
JOIN authors a ON a.id = w.author_id
JOIN LATERAL (
    SELECT version, min_app_version, permissions
    FROM wallpaper_versions
    WHERE wallpaper_id = w.id AND published_at <= CURRENT_TIMESTAMP
    ORDER BY published_at DESC, version DESC
    LIMIT 1
) v ON true
WHERE w.published;
