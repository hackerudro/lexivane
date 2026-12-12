/* Lexivane public pages: theme, menu, Bengali meanings, home demonstration,
   explorer filter, word of the day, service worker. No framework. Every feature
   is an enhancement: the pages are complete without this file. */
(function () {
  'use strict'
  var doc = document
  var root = doc.documentElement
  var store = {
    get: function (k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set: function (k, v) { try { localStorage.setItem(k, v) } catch (e) { /* storage blocked: the choice lasts for this page */ } },
  }
  function el(tag, cls, text) {
    var n = doc.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  // ----- theme (localStorage key: lexivane-theme) -----
  var themeBtn = doc.querySelector('[data-theme-toggle]')
  function isDark() {
    var t = root.getAttribute('data-theme')
    return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  function labelTheme() {
    if (themeBtn) themeBtn.setAttribute('aria-label', isDark() ? 'Switch to light theme' : 'Switch to dark theme')
  }
  if (themeBtn) {
    labelTheme()
    themeBtn.addEventListener('click', function () {
      var next = isDark() ? 'light' : 'dark'
      root.setAttribute('data-theme', next)
      store.set('lexivane-theme', next)
      labelTheme()
    })
  }

  // ----- mobile menu -----
  var menuBtn = doc.querySelector('[data-menu]')
  function setMenu(open) {
    root.classList.toggle('menu-open', open)
    menuBtn.setAttribute('aria-expanded', String(open))
  }
  if (menuBtn) {
    menuBtn.addEventListener('click', function () { setMenu(!root.classList.contains('menu-open')) })
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && root.classList.contains('menu-open')) { setMenu(false); menuBtn.focus() }
    })
    doc.addEventListener('click', function (e) {
      if (root.classList.contains('menu-open') && !e.target.closest('.site-header')) setMenu(false)
    })
  }

  // ----- "More" in the header: a <details>, so it already opens and closes without this -----
  // Added here: it closes on Escape, on a click outside and when focus leaves it. In the
  // small-screen menu its links are listed with the others, so the group is kept open.
  var more = doc.querySelector('.nav-more')
  if (more) {
    var narrow = window.matchMedia('(max-width: 960px)')
    var syncMore = function () { more.open = narrow.matches }
    syncMore()
    if (narrow.addEventListener) narrow.addEventListener('change', syncMore)
    else if (narrow.addListener) narrow.addListener(syncMore)
    doc.addEventListener('click', function (e) {
      if (!narrow.matches && more.open && !more.contains(e.target)) more.open = false
    })
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !narrow.matches && more.open) { more.open = false; more.querySelector('summary').focus() }
    })
    more.addEventListener('focusout', function (e) {
      if (!narrow.matches && more.open && e.relatedTarget && !more.contains(e.relatedTarget)) more.open = false
    })
  }

  // ----- Bengali meanings (localStorage key: lexivane-bn) -----
  var bnBoxes = doc.querySelectorAll('[data-bn-toggle]')
  if (bnBoxes.length) {
    var bnOn = root.getAttribute('data-bn') === 'on'
    bnBoxes.forEach(function (box) {
      box.checked = bnOn
      box.addEventListener('change', function () {
        var on = box.checked
        if (on) root.setAttribute('data-bn', 'on')
        else root.removeAttribute('data-bn')
        store.set('lexivane-bn', on ? 'on' : 'off')
        bnBoxes.forEach(function (b) { b.checked = on })
      })
    })
  }

  // ----- home: word-family demonstration -----
  var demo = doc.querySelector('[data-demo]')
  if (demo) {
    var selectNode = function (panel, key) {
      panel.querySelectorAll('.node[data-key]').forEach(function (n) {
        var on = n.getAttribute('data-key') === key
        n.classList.toggle('sel', on)
        if (on) n.setAttribute('aria-current', 'true')
        else n.removeAttribute('aria-current')
      })
      panel.querySelectorAll('.demo-list > li').forEach(function (li) {
        li.classList.toggle('is-on', li.getAttribute('data-key') === key)
      })
    }
    demo.querySelectorAll('.demo-panel').forEach(function (panel) {
      var first = panel.querySelector('.demo-list > li.is-on')
      if (first) selectNode(panel, first.getAttribute('data-key'))
    })
    demo.addEventListener('click', function (e) {
      var all = e.target.closest('[data-demo-all]')
      if (all) {
        var p = all.closest('.demo-panel')
        var on = p.classList.toggle('show-all')
        all.setAttribute('aria-pressed', String(on))
        return
      }
      var node = e.target.closest('a.node[data-key]')
      // a plain click selects the word; a modified click still opens its page
      if (!node || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return
      e.preventDefault()
      var panel = node.closest('.demo-panel')
      panel.classList.remove('show-all')
      var btn = panel.querySelector('[data-demo-all]')
      if (btn) btn.setAttribute('aria-pressed', 'false')
      selectNode(panel, node.getAttribute('data-key'))
    })
    // arrow keys move between the words of the visible graph
    demo.addEventListener('keydown', function (e) {
      var node = e.target.closest && e.target.closest('a.node')
      if (!node) return
      var step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
      if (!step) return
      var nodes = Array.prototype.slice.call(node.closest('svg').querySelectorAll('a.node'))
      var next = nodes[(nodes.indexOf(node) + step + nodes.length) % nodes.length]
      if (next) { e.preventDefault(); next.focus() }
    })
  }

  // ----- explorer: filter over /data/search.json, loaded on first use -----
  var filter = doc.querySelector('[data-explorer]')
  if (filter) {
    var input = filter.querySelector('input')
    var status = doc.getElementById('x-status')
    var results = doc.getElementById('x-results')
    var idle = status.textContent
    var POS = { n: 'noun', v: 'verb', j: 'adjective', r: 'adverb' }
    var LIMIT = 40
    var index = null
    var loading = null
    var timer = 0
    var slug = function (w) { return w.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') }
    var load = function () {
      return loading || (loading = fetch('/data/search.json').then(function (r) {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      }).then(function (rows) { index = rows }))
    }
    var run = function () {
      var q = input.value.trim().toLowerCase()
      if (!q) {
        results.hidden = true
        results.textContent = ''
        status.textContent = idle
        return
      }
      load().then(function () {
        if (input.value.trim().toLowerCase() !== q) return
        var starts = []
        var inside = []
        for (var i = 0; i < index.length; i++) {
          var at = index[i][0].toLowerCase().indexOf(q)
          if (at === 0) starts.push(index[i])
          else if (at > 0 && q.length > 1) inside.push(index[i])
        }
        var hits = starts.concat(inside)
        results.textContent = ''
        hits.slice(0, LIMIT).forEach(function (row) {
          var li = el('li')
          var main = el('div', 'row-main')
          var a = el('a', 'row-title', row[0])
          a.href = '/words/' + slug(row[0]) + '/'
          main.appendChild(a)
          main.appendChild(el('span', 'row-pos', POS[row[1]] || row[1]))
          main.appendChild(el('span', 'row-text', row[2]))
          li.appendChild(main)
          results.appendChild(li)
        })
        results.hidden = !hits.length
        results.className = 'rows word-rows'
        status.textContent = hits.length
          ? (hits.length === 1 ? '1 entry matches.' : hits.length + ' entries match' + (hits.length > LIMIT ? '; the first ' + LIMIT + ' are shown.' : '.'))
          : 'No entry matches "' + input.value.trim() + '".'
      }).catch(function () {
        loading = null
        status.textContent = 'The word list could not be loaded. Use the letter pages instead.'
      })
    }
    filter.addEventListener('submit', function (e) { e.preventDefault(); run() })
    input.addEventListener('focus', function () { load().catch(function () { loading = null }) }, { once: true })
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 90) })
    var preset = new URLSearchParams(location.search).get('q')
    if (preset) { input.value = preset; run() }
  }

  // ----- word of the day: the same word for everyone on the same UTC date -----
  var wotd = doc.querySelector('[data-wotd]')
  if (wotd) {
    var count = Number(wotd.getAttribute('data-count'))
    var day = Math.floor(Date.now() / 86400000)
    if (count && day % count !== Number(wotd.getAttribute('data-index'))) {
      fetch('/data/wotd.json').then(function (r) { return r.ok ? r.json() : Promise.reject() }).then(function (list) {
        var x = list[day % list.length]
        if (!x) return
        var f = function (name) { return wotd.querySelector('[data-f="' + name + '"]') }
        var text = function (name, value) { var n = f(name); if (n) n.textContent = value }
        var href = function (name, value) { var n = f(name); if (n) n.setAttribute('href', value) }
        var date = new Date(day * 86400000)
        var time = f('date')
        if (time) {
          time.setAttribute('datetime', date.toISOString().slice(0, 10))
          time.textContent = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
        }
        text('word', x.w); text('pos', x.p); text('ipa', x.i); text('say', x.s); text('def', x.d); text('bn', x.b)
        text('level', x.l ? 'Level ' + x.l + ' (editorial estimate)' : 'Level not set')
        href('link', '/words/' + x.u + '/'); href('link2', '/words/' + x.u + '/')
        href('family', '/families/' + x.f + '/'); href('practise', '/app/#family-' + x.f)
        x.e.forEach(function (ex, i) {
          var dd = f('ex' + i)
          if (!dd) return
          dd.textContent = ''
          if (ex[1] < 0) { dd.textContent = ex[0]; return }
          dd.appendChild(doc.createTextNode(ex[0].slice(0, ex[1])))
          dd.appendChild(el('b', '', ex[0].slice(ex[1], ex[2])))
          dd.appendChild(doc.createTextNode(ex[0].slice(ex[2])))
        })
      }).catch(function () { /* the prerendered word stays */ })
    }
  }

  // ----- service worker -----
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { /* the site works without it */ })
    })
  }
})()
