-- No IP, session, device or account information is retained for downloads.
CREATE TABLE wallpaper_downloads (
    wallpaper_id UUID NOT NULL REFERENCES wallpapers(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    downloads BIGINT NOT NULL CHECK (downloads > 0),
    PRIMARY KEY (wallpaper_id, day)
);
CREATE INDEX wallpaper_download_day ON wallpaper_downloads (day);

CREATE FUNCTION workshop_day() RETURNS DATE
LANGUAGE SQL STABLE AS $$
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date
$$;

-- Keys are language-independent and can be bookmarked. Preserve old example labels as aliases.
CREATE TABLE workshop_tags (
    key TEXT PRIMARY KEY,
    label_zh TEXT NOT NULL UNIQUE,
    label_en TEXT NOT NULL UNIQUE,
    position SMALLINT NOT NULL UNIQUE,
    aliases TEXT[] NOT NULL DEFAULT '{}'
);
INSERT INTO workshop_tags (position, key, label_zh, label_en) VALUES
 (1, 'anime', '动漫', 'Anime'),
 (2, 'people', '人物', 'People'),
 (3, 'landscape', '风景', 'Landscape'),
 (4, '3d', '3D', '3D'),
 (5, 'abstract', '抽象', 'Abstract'),
 (6, 'music', '音乐', 'Music'),
 (7, 'space', '宇宙', 'Space'),
 (8, 'pixel', '像素', 'Pixel art'),
 (9, 'nature', '自然', 'Nature'),
 (10, 'clock', '时钟', 'Clock'),
 (11, 'glass', '玻璃', 'Glass'),
 (12, 'harbor', '海港', 'Harbor'),
 (13, 'parallax', '视差', 'Parallax'),
 (14, 'black-hole', '黑洞', 'Black hole'),
 (15, 'ribbons', '丝带', 'Ribbons'),
 (16, 'koi', '锦鲤', 'Koi'),
 (17, 'autumn', '秋日', 'Autumn'),
 (18, 'lanterns', '灯火', 'Lanterns'),
 (19, 'aurora', '极光', 'Aurora'),
 (20, 'stars', '星空', 'Stars'),
 (21, 'other', '其他', 'Other');
UPDATE workshop_tags SET aliases = ARRAY['太空'] WHERE key = 'space';
UPDATE workshop_tags SET aliases = ARRAY['像素画'] WHERE key = 'pixel';

-- Only the original seven built-ins get additional categories on an existing server.
-- The seed script uses the same keys for databases initialized after this migration.
CREATE FUNCTION workshop_seed_tags() RETURNS VOID
LANGUAGE SQL AS $$
    WITH examples(cover, keys) AS (VALUES
        ('tide-clock', ARRAY['clock','music','glass','3d']),
        ('fishing-village', ARRAY['landscape','harbor','parallax','pixel']),
        ('gargantua', ARRAY['space','black-hole','music','3d']),
        ('bloom', ARRAY['abstract','music','ribbons','3d']),
        ('spring-creek', ARRAY['landscape','pixel','koi','people','nature']),
        ('autumn-canal', ARRAY['landscape','autumn','lanterns','pixel']),
        ('aurora', ARRAY['landscape','aurora','stars','nature'])
    ), labels AS (
        SELECT cover, array_agg(label_zh ORDER BY ord) AS zh, array_agg(label_en ORDER BY ord) AS en
        FROM examples, unnest(keys) WITH ORDINALITY AS k(key, ord)
        JOIN workshop_tags USING (key)
        GROUP BY cover
    )
    UPDATE wallpapers w SET tags_zh=l.zh, tags_en=l.en
    FROM labels l
    WHERE w.cover_key=l.cover AND w.author_id='00000000-0000-4000-8000-100000000001'
      AND (w.tags_zh, w.tags_en) IS DISTINCT FROM (l.zh, l.en)
$$;
SELECT workshop_seed_tags();

UPDATE wallpapers SET tags_zh=ARRAY['其他'], tags_en=ARRAY['Other']
WHERE cardinality(tags_en)=0;
ALTER TABLE wallpapers ALTER COLUMN tags_zh SET DEFAULT ARRAY['其他'];
ALTER TABLE wallpapers ALTER COLUMN tags_en SET DEFAULT ARRAY['Other'];
CREATE INDEX wallpaper_tags_en ON wallpapers USING gin(tags_en);

-- Preserve the previous view for rolling deploys. Never select file bytes for browsing.
CREATE VIEW discovery_catalog AS
SELECT w.*, stats.downloads, stats.today_downloads,
       ARRAY(SELECT t.key FROM unnest(w.tags_en) WITH ORDINALITY AS e(label, ord)
             JOIN workshop_tags t ON t.label_en=e.label ORDER BY ord) AS tag_keys
FROM workshop_catalog w
CROSS JOIN LATERAL (
    SELECT coalesce(sum(d.downloads),0)::bigint AS downloads,
           coalesce(max(d.downloads) FILTER (WHERE d.day=workshop_day()),0) AS today_downloads
    FROM wallpaper_downloads d WHERE d.wallpaper_id=w.id
) stats;
