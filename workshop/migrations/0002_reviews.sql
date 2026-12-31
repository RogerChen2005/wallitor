CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
);

-- Reviews belong to a work across releases. Resubmitting replaces the old vote.
CREATE TABLE wallpaper_reviews (
    wallpaper_id UUID NOT NULL REFERENCES wallpapers(id) ON DELETE CASCADE,
    reviewer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment TEXT CHECK (char_length(comment) BETWEEN 1 AND 500 AND btrim(comment) <> ''),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (wallpaper_id, reviewer_id)
);

CREATE INDEX reviews_latest_comments
    ON wallpaper_reviews (wallpaper_id, updated_at DESC, reviewer_id DESC)
    WHERE comment IS NOT NULL;

-- Share the same aggregate across list, detail and review responses. Star-only
-- votes participate equally. AVG returns NULL, not a zero-star rating, if empty.
CREATE VIEW catalog_wallpapers AS
SELECT w.*, ratings.rating_average, ratings.rating_count
FROM published_wallpapers w
CROSS JOIN LATERAL (
    SELECT avg(stars)::double precision AS rating_average, count(*) AS rating_count
    FROM wallpaper_reviews
    WHERE wallpaper_id = w.id
) ratings;
