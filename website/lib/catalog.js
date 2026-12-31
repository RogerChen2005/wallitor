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
// Only reviewed scenes from the repository may be included in this list.
export const examples = [
  ['tide-clock', '潮汐时钟', 'Tide Clock', '随音乐律动的磨砂玻璃', 'Audio-reactive frosted glass', 'api'],
  [
    'fishing-village',
    '海风渔村',
    'Harbor Breeze',
    '移动鼠标体验景深视差',
    'Move the pointer for parallax',
    'personalization'
  ],
  ['gargantua', '卡冈图雅', 'Gargantua', '指针视角与吸积盘律动', 'Pointer tilt and disk pulse', 'api'],
  ['bloom', '流光', 'Bloom', '系统强调色与丝带律动', 'Accent color and beat', 'api'],
  [
    'spring-creek',
    '春溪垂钓',
    'Spring Fishing',
    '锦鲤避让桌面图标',
    'Koi avoid desktop icons',
    'api'
  ],
  ['autumn-canal', '暮秋灯舟', 'Autumn Canal', '暮色与灯火随时间变化', 'Lanterns at dusk', 'api'],
  ['aurora', '极光湖畔', 'Aurora Lake', '星空随当地时间变化', 'Stars follow local time', 'api']
]
export function locationFor(id, lang) {
  const root = lang === 'zh' ? '' : 'en/'
  if (id === 'home') return root + 'index.html'
  return root + 'docs/' + (id === 'getting-started' ? '' : id + '/') + 'index.html'
}
export function guideInfo(route) {
  const lang = route.lang === 'en' ? 'en' : 'zh'
  const path = route.entry.id.split('/')
  const id = path.at(-1) === 'docs' ? 'getting-started' : path.at(-1)
  return { id, lang, base: '../'.repeat(path.length) }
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
