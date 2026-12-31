// Stable document slugs are shared across translations. Keep routes independent
// from the eventual workshop and any user-generated content.
export const languages = ['zh', 'en']
export const github = 'https://github.com/r3turNO/wallitor'
export const release = github + '/releases/latest'
export const pages = [
  ['home', 'house', '文档首页', 'Overview'],
  ['getting-started', 'rocket', '快速开始', 'Quick start'],
  ['library', 'images', '壁纸库', 'Library'],
  ['displays', 'monitor', '屏幕与播放', 'Displays & playback'],
  ['html', 'code-xml', '制作 HTML 壁纸', 'HTML wallpapers'],
  ['personalization', 'sliders-horizontal', '个性化参数', 'Custom controls'],
  ['agent', 'terminal', 'Agent 与 CLI', 'Agents & CLI'],
  ['package', 'package', '打包与分享', 'Sharing packages'],
  ['api', 'braces', 'API 参考', 'API reference'],
  ['examples', 'panels-top-left', '壁纸示例', 'Examples'],
  ['troubleshooting', 'circle-help', '常见问题', 'Troubleshooting']
]
export const groups = [
  ['开始使用', 'Get started', ['home', 'getting-started', 'library', 'displays']],
  ['创作指南', 'Create', ['html', 'personalization', 'agent', 'package']],
  ['参考资料', 'Resources', ['api', 'examples', 'troubleshooting']]
]
// Only trusted, built-in scenes may be included in this list.
export const examples = [
  ['tide-clock', '潮汐时钟', 'Tide Clock', '时钟与音频频谱', 'Clock and spectrum', 'api'],
  [
    'fishing-village',
    '海风渔村',
    'Harbor Breeze',
    '景深与镜头视差',
    'Depth and parallax',
    'personalization'
  ],
  ['gargantua', '卡冈图雅', 'Gargantua', 'WebGL 引力透镜', 'WebGL lensing', 'html'],
  ['bloom', '流光', 'Bloom', '丝带与图标避让', 'Icon-aware ribbons', 'api'],
  [
    'spring-creek',
    '春溪垂钓',
    'Spring Fishing',
    '像素画与水面倒影',
    'Pixel art reflections',
    'html'
  ],
  ['autumn-canal', '暮秋灯舟', 'Autumn Canal', '灯火与昼夜氛围', 'Water and lanterns', 'html'],
  ['aurora', '极光湖畔', 'Aurora Lake', '极光与雪山倒影', 'Reflected northern lights', 'html']
]
export function locationFor(id, lang) {
  if (id === 'home') return lang === 'zh' ? 'index.html' : 'en/index.html'
  return `docs/${lang}/${id}.html`
}
export function catalog(lang) {
  const zh = lang === 'zh'
  const links = Object.fromEntries(
    pages.map(([id, icon, cn, en]) => [
      id,
      { id, icon, label: zh ? cn : en, url: locationFor(id, lang) }
    ])
  )
  const nav = groups.map(([cn, en, ids]) => ({
    label: zh ? cn : en,
    entries: ids.map((id) => links[id])
  }))
  const samples = examples.map(([id, cn, en, subCn, subEn, guide]) => ({
    id,
    label: zh ? cn : en,
    sub: zh ? subCn : subEn,
    guide: links[guide]
  }))
  return { zh, lang, links, nav, samples, release, github }
}
