;(() => {
  'use strict'
  const search = document.querySelector('#doc-search')
  const input = search.querySelector('.query input')
  const hits = search.querySelector('#hits')
  const trigger = document.querySelector('.find')
  const { lang, base, suggestions } = search.dataset
  const zh = lang === 'zh'
  const index = window.wallitorIndex
  const suggested = JSON.parse(suggestions)
    .map((url) => index.find((entry) => entry.url === url))
    .filter(Boolean)
  let engine
  let active = -1

  function choose(i, scroll) {
    hits.children[active]?.setAttribute('aria-selected', 'false')
    active = i
    const row = hits.children[i]
    if (!row) {
      input.removeAttribute('aria-activedescendant')
      return
    }
    row.setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', row.id)
    if (scroll) row.scrollIntoView({ block: 'nearest' })
  }

  function refresh() {
    const q = input.value.trim()
    const term = q.toLowerCase()
    let rows = suggested
    if (q) {
      // Exact channel keys (e.g. audio.spectrum) should rank ahead of token matches.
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
    search.querySelector('.result-info').textContent = !q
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
      const pos = text.toLowerCase().indexOf(term)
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
    if (!engine) {
      const segmenter = new Intl.Segmenter(lang, { granularity: 'word' })
      engine = new MiniSearch({
        fields: ['name', 'page', 'text'],
        tokenize: (text) =>
          Array.from(segmenter.segment(text))
            .filter((s) => s.isWordLike)
            .map((s) => s.segment)
      })
      engine.addAll(index.map((row, id) => ({ ...row, id })))
    }
    input.value = ''
    refresh()
    search.showModal()
    input.focus()
  }

  if (navigator.platform.includes('Mac')) trigger.querySelector('kbd').textContent = '⌘ K'
  trigger.onclick = openSearch
  input.oninput = refresh
  search.querySelector('.close').onclick = () => search.close()
  search.onclick = (event) => {
    if (event.target === search) search.close()
  }
  document.addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      if (!document.querySelector('dialog[open]')) openSearch()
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
