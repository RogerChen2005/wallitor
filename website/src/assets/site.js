;(() => {
  'use strict'
  const $ = (selector) => document.querySelector(selector)
  const root = document.documentElement
  const zh = root.lang === 'zh-CN'
  const base = root.dataset.root
  const theme = $('.theme')
  const locale = $('.locale')
  const languages = $('#langs')
  const menu = $('.menu')
  const phone = matchMedia('(max-width: 940px)')

  // On file: URLs Chromium can navigate into the HTML instead of saving it.
  // Only the offline edition needs a local copy with a same-origin blob URL.
  if (location.protocol === 'file:' && $('a[download]')) {
    const script = document.createElement('script')
    script.src = base + 'assets/offline-sources.js'
    document.head.append(script)
    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[download]')
      if (!link) return
      event.preventDefault()
      const name = link.pathname.split('/').pop()
      function save() {
        const source = window.wallitorSources[name]
        if (typeof source !== 'string') return
        const download = document.createElement('a')
        download.href = URL.createObjectURL(
          new Blob([source], { type: 'application/octet-stream' })
        )
        download.download = name
        download.click()
        setTimeout(() => URL.revokeObjectURL(download.href), 60000)
      }
      if (window.wallitorSources) save()
      else script.addEventListener('load', save, { once: true })
    })
  }

  function labelTheme() {
    const dark = root.dataset.theme === 'dark'
    theme.title = dark
      ? zh
        ? '切换到浅色'
        : 'Use light mode'
      : zh
        ? '切换到深色'
        : 'Use dark mode'
    theme.setAttribute('aria-pressed', String(dark))
  }
  labelTheme()
  theme.onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    labelTheme()
    try {
      localStorage.setItem('wallitor:theme', root.dataset.theme)
    } catch {}
  }
  function language(open) {
    languages.hidden = !open
    locale.setAttribute('aria-expanded', String(open))
  }
  function nav(open) {
    document.body.classList.toggle('nav-open', open)
    menu.setAttribute('aria-expanded', String(open))
    $('.scrim').hidden = !open
    $('main').inert = open
  }
  locale.onclick = () => {
    nav(false)
    language(languages.hidden)
  }
  menu.onclick = () => nav($('.scrim').hidden)
  $('.scrim').onclick = () => nav(false)
  $('#side').onclick = (event) => {
    if (event.target.closest('a')) nav(false)
  }
  phone.addEventListener('change', () => nav(false))
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.languages')) language(false)
  })
  document.addEventListener('focusin', (event) => {
    if (!event.target.closest('.languages')) language(false)
  })
  // Keep the current section visible on shorter screens.
  const current = $('#side [aria-current]')
  if (current && current.offsetTop > $('#side').clientHeight - 60)
    $('#side').scrollTop = current.offsetTop - 120
  const chapters = Array.from(document.querySelectorAll('.toc a'), (link) => ({
    link,
    heading: document.getElementById(decodeURIComponent(link.hash.slice(1)))
  })).filter((chapter) => chapter.heading)
  if (chapters.length) {
    function mark() {
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 8
      const here = end
        ? chapters.at(-1)
        : chapters.findLast((c) => c.heading.getBoundingClientRect().top <= 130) || chapters[0]
      for (const c of chapters) {
        if (c === here) c.link.setAttribute('aria-current', 'location')
        else c.link.removeAttribute('aria-current')
      }
    }
    addEventListener('scroll', mark, { passive: true })
    mark()
    $('.mobile-toc').onclick = (e) => {
      if (e.target.closest('a')) $('.mobile-toc').open = false
    }
  }
  for (const button of document.querySelectorAll('[data-copy]')) {
    const initial = button.textContent
    let timer
    button.onclick = async () => {
      const code = button.closest('.snippet').querySelector('code')
      try {
        await navigator.clipboard.writeText(code.textContent)
        button.textContent = zh ? '已复制' : 'Copied'
      } catch {
        const range = document.createRange()
        range.selectNodeContents(code)
        const selection = getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        button.textContent = zh ? '已选中，按 Ctrl+C' : 'Selected · Ctrl+C'
      }
      clearTimeout(timer)
      timer = setTimeout(() => {
        button.textContent = initial
      }, 2200)
    }
  }

  const search = $('.search-dialog')
  const input = $('.query input')
  const hits = $('#hits')
  const index = window.wallitorIndex
  let engine
  let active = -1
  const segmenter = new Intl.Segmenter(root.lang, { granularity: 'word' })
  function tokenize(text) {
    return Array.from(segmenter.segment(text))
      .filter((s) => s.isWordLike)
      .map((s) => s.segment)
  }
  function choose(i, scroll) {
    active = i
    for (const row of hits.children)
      row.setAttribute('aria-selected', String(row === hits.children[active]))
    const selected = hits.children[active]
    if (!selected) {
      input.removeAttribute('aria-activedescendant')
      return
    }
    input.setAttribute('aria-activedescendant', selected.id)
    if (scroll) selected.scrollIntoView({ block: 'nearest' })
  }
  function refresh() {
    const q = input.value.trim()
    let rows
    if (!q) {
      rows = ['getting-started', 'html', 'api', 'examples'].map((slug) =>
        index.find((doc) => doc.url.endsWith('/' + slug + '.html'))
      )
    } else {
      const term = q.toLowerCase()
      const exact = index.filter((item) => item.name.toLowerCase().includes(term))
      const partial = index.filter((item) => item.text.toLowerCase().includes(term))
      const matches = engine.search(q, {
        prefix: true,
        combineWith: 'AND',
        boost: { name: 4, page: 2 }
      })
      rows = [...new Set([...exact, ...partial, ...matches.map((match) => index[match.id])])].slice(
        0,
        18
      )
    }
    hits.replaceChildren()
    $('.result-info').textContent = !q
      ? zh
        ? '常用页面'
        : 'Suggested pages'
      : rows.length
        ? zh
          ? '搜索结果'
          : 'Search results'
        : zh
          ? '没有找到相关内容，请尝试其他关键词。'
          : 'No results. Try a different search.'
    rows.forEach(({ url, name, text, page }, i) => {
      const a = document.createElement('a')
      a.id = 'match-' + i
      a.role = 'option'
      a.tabIndex = -1
      a.href = base + url
      a.textContent = name
      const snippet = document.createElement('small')
      const pos = text.toLowerCase().indexOf(q.toLowerCase())
      const from = Math.max(0, pos - (zh ? 12 : 24))
      snippet.textContent = page + (text ? '  ·  ' + (from ? '…' : '') + text.slice(from) : '')
      a.append(snippet)
      a.onpointermove = () => {
        if (active !== i) choose(i, false)
      }
      a.onclick = () => search.close()
      hits.append(a)
    })
    hits.scrollTop = 0
    choose(0, false)
  }
  function openSearch() {
    nav(false)
    language(false)
    if (!engine) {
      engine = new MiniSearch({ fields: ['name', 'page', 'text'], tokenize })
      engine.addAll(index.map((row, id) => ({ ...row, id })))
    }
    input.value = ''
    refresh()
    search.showModal()
    input.focus()
  }
  const mac = navigator.platform.includes('Mac')
  if (mac) $('.find kbd').textContent = '⌘ K'
  $('.find').onclick = openSearch
  input.oninput = refresh
  search.querySelector('.close').onclick = () => search.close()
  search.onclick = (e) => {
    if (e.target === search) search.close()
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('dialog[open]')) {
      if (!languages.hidden) {
        language(false)
        locale.focus()
      }
      if (!$('.scrim').hidden) {
        nav(false)
        menu.focus()
      }
    }
    if (event.isComposing) return
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === 'k' &&
      !$('#preview[open]')
    ) {
      event.preventDefault()
      if (!search.open) openSearch()
    }
    if (!search.open || !hits.children.length || event.target !== input) return
    if (event.key === 'Enter') {
      event.preventDefault()
      hits.children[active]?.click()
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const n = hits.children.length
      choose((active + (event.key === 'ArrowDown' ? 1 : -1) + n) % n, true)
    }
  })
})()
