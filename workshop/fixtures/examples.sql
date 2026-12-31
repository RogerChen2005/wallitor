-- Optional local fixtures for the seven built-in examples in website/lib/catalog.js.
-- Version 1.0.0 and the publication time are tutorial values, not release history.
BEGIN;

INSERT INTO public.authors (id, name)
VALUES ('00000000-0000-4000-8000-100000000001', 'Wallitor')
ON CONFLICT DO NOTHING;

INSERT INTO public.wallpapers (
    id, author_id, title_zh, title_en, description_zh, description_en,
    cover_key, media_type, published
)
VALUES
    (
        '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-100000000001',
        '潮汐时钟', 'Tide Clock',
        '磨砂玻璃环随低音律动，表盘刻度显示音乐频谱。时钟会跟随系统切换明暗主题。',
        'Frosted glass rings pulse with the bass. The dial displays the music spectrum and follows the system theme.',
        'tide-clock', 'html', TRUE
    ),
    (
        '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-100000000001',
        '海风渔村', 'Harbor Breeze',
        '渔船停靠在灯塔旁。开启指针交互后，移动鼠标可看到码头和远处村落之间的视差。',
        'Fishing boats rest beside the lighthouse. Enable pointer interaction and move the mouse to see parallax between the pier and the village.',
        'fishing-village', 'html', TRUE
    ),
    (
        '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-100000000001',
        '卡冈图雅', 'Gargantua',
        '黑洞周围的吸积盘随音乐节拍起伏。开启指针交互后，可以用鼠标改变观察角度。',
        'An accretion disk pulses to the beat around a black hole. Enable pointer interaction to tilt the view.',
        'gargantua', 'html', TRUE
    ),
    (
        '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-100000000001',
        '流光', 'Bloom',
        '层叠的彩色丝带随音乐节拍舒展。可以自选颜色，也可以跟随系统强调色。',
        'Layers of ribbons unfold to the beat. Pick a color or follow the system accent color.',
        'bloom', 'html', TRUE
    ),
    (
        '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-100000000001',
        '春溪垂钓', 'Spring Fishing',
        '樱花树下的钓客静坐在木码头上。开启图标避让后，溪水里的锦鲤会游过桌面图标之间的空隙。',
        'An angler sits on a wooden pier under cherry blossoms. With icon avoidance enabled, koi swim between desktop icons.',
        'spring-creek', 'html', TRUE
    ),
    (
        '00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-100000000001',
        '暮秋灯舟', 'Autumn Canal',
        '秋叶飘落在运河上。暮色随当地时间变化，沿岸灯火也会响应系统主题。',
        'Autumn leaves drift over the canal. Dusk follows local time and the lights along the bank respond to the system theme.',
        'autumn-canal', 'html', TRUE
    ),
    (
        '00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-100000000001',
        '极光湖畔', 'Aurora Lake',
        '极光掠过雪山与湖面。开启时间同步后，星空随当地时间变化。',
        'The aurora sweeps over snowcapped peaks and a lake. Turn on time sync to see the stars change with local time.',
        'aurora', 'html', TRUE
    )
ON CONFLICT DO NOTHING;

SELECT workshop_seed_tags();

-- Match the entry HTML's wallitor-api.uses array. Pointer access is a separate local setting.
INSERT INTO public.wallpaper_versions (wallpaper_id, version, min_app_version, permissions, published_at)
SELECT id, '1.0.0', '1.4.1', sample.permissions, TIMESTAMPTZ '2025-01-01 00:00:00+00'
FROM public.wallpapers
JOIN (VALUES
    ('tide-clock', ARRAY['system.theme', 'system.language', 'system.load', 'system.power', 'audio.spectrum', 'desktop.icons']),
    ('fishing-village', ARRAY[]::TEXT[]),
    ('gargantua', ARRAY['audio.beat']),
    ('bloom', ARRAY['system.accentColor', 'audio.beat']),
    ('spring-creek', ARRAY['desktop.icons']),
    ('autumn-canal', ARRAY['system.theme']),
    ('aurora', ARRAY[]::TEXT[])
) AS sample(cover_key, permissions) USING (cover_key)
WHERE author_id = '00000000-0000-4000-8000-100000000001'
  AND id BETWEEN '00000000-0000-4000-8000-000000000001' AND '00000000-0000-4000-8000-000000000007'
ON CONFLICT DO NOTHING;

COMMIT;
