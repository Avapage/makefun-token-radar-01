// Launch Radar's dashboard. Reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, the already-trading set and the products set aside, with a filterable,
// sortable table and a per-protocol detail drawer. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, watch: false, tab: 'board', sort: 'implied', dir: -1, selected: null };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtFull(n) { return n === null || n === undefined ? 'n/a' : usd0.format(n); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n.toFixed(3) + 'x'; }
  // The page recomputes a row's implied value from the factors data.js carries, the same
  // arithmetic lib/model.ts ran, so the number on the board and the number in the drawer agree.
  function impliedOf(r) {
    return Math.max(1, Math.round(r.tvl_usd * r.model.multiple * r.model.growth_factor * r.model.durability_factor * r.model.breadth_factor));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var p = new URLSearchParams(hash);
    if (p.get('q')) state.q = p.get('q');
    if (p.get('cat')) state.category = p.get('cat');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('tvl')) state.minTvl = Number(p.get('tvl')) || 0;
    if (p.get('watch') === '1') state.watch = true;
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('cat', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.minTvl) p.set('tvl', String(state.minTvl));
    if (state.watch) p.set('watch', '1');
    if (state.tab !== 'board') p.set('tab', state.tab);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.selected) p.set('p', state.selected);
    var next = p.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.on_watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'multiple') { av = a.model.multiple; bv = b.model.multiple; }
      else if (key === 'signal') { av = a.signal; bv = b.signal; }
      else if (key === 'rank') { av = a.rank; bv = b.rank; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'ring', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name' }, 'LAUNCH ', el('em', { text: 'RADAR' }))),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Universe ', el('b', { text: String(DATA.counts.protocols) + ' protocols' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))));
  }

  function lede() {
    var total = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, DATA.counts.watchlist + ' watchlist protocols, ', el('span', { class: 'hl', text: DATA.counts.board + ' launches ranked' }), ', one implied value each'),
        el('p', { text: 'Every protocol here records no token of its own. The board prices what a launch could be worth if each protocol\u2019s record stayed as it is, from the snapshot\u2019s own figures alone, and gives each row the steps to farm it before a token exists. Implied value is this board\u2019s claim, not a promise and not a prediction that a token will come.' })),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.counts.watchlist + ' / ' + DATA.counts.watchlist })),
        el('div', { class: 'fact' }, el('span', { text: 'Ranked rows' }), el('b', { text: String(DATA.counts.board) })),
        el('div', { class: 'fact' }, el('span', { text: 'Board implied total' }), el('b', { text: fmtUsd(total) })),
        el('div', { class: 'fact' }, el('span', { text: 'Set aside: trading / products' }), el('b', { text: DATA.counts.live + ' / ' + DATA.counts.products }))));
  }

  function modelStrip() {
    return el('section', { class: 'model-strip' },
      el('h2', { text: 'How the radar prices a launch' }),
      el('p', { text: 'The multiple is not a constant: it is the median market-cap-to-TVL of the tokenized protocols in this same snapshot, taken from the protocol\u2019s own category where at least four peers carry it, else from its category family (one vote per category), else from all ' + DATA.counts.peer_protocols + ' peers (median ' + fmtMult(DATA.global_multiple) + '). Exchange and chain gas tokens are excluded from the peers. No protocol name is special-cased.' }),
      el('div', { class: 'formula' }, 'implied = round( tvl ', el('b', { text: 'x peer multiple' }), ' x growth x durability x breadth )'),
      el('div', { class: 'factor-row' },
        el('span', { class: 'factor' }, el('b', { text: 'growth' }), ' 1 + clamp(7d change, -60%, +150%) x 0.30'),
        el('span', { class: 'factor' }, el('b', { text: 'durability' }), ' 0.80 to 1.15 by log age with no token'),
        el('span', { class: 'factor' }, el('b', { text: 'breadth' }), ' +1.5% per extra chain, to +9%'),
        el('span', { class: 'factor' }, el('b', { text: 'signal' }), ' a 0-100 farming-priority score: size, momentum, durability')));
  }

  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorized'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); renderTable(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      cats.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); }));
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); renderTable(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); }));
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); renderTable(); });
    var tvlSel = el('select', { id: 'tvl', 'aria-label': 'Minimum TVL' },
      [['0', 'Any TVL'], ['25000000', 'TVL $25M+'], ['100000000', 'TVL $100M+'], ['500000000', 'TVL $500M+'], ['1000000000', 'TVL $1B+']].map(function (o) {
        return el('option', { value: o[0], text: o[1], selected: String(state.minTvl) === o[0] ? 'selected' : null });
      }));
    tvlSel.addEventListener('change', function () { state.minTvl = Number(tvlSel.value) || 0; writeHash(); renderTable(); });
    var watchBox = el('input', { type: 'checkbox', id: 'watch', checked: state.watch ? 'checked' : null });
    watchBox.addEventListener('change', function () { state.watch = watchBox.checked; writeHash(); renderTable(); });
    function tab(id, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === id ? 'true' : 'false', text: label, onclick: function () { state.tab = id; writeHash(); render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('label', { for: 'tvl', text: 'Size' }), tvlSel),
      el('div', { class: 'field check' }, watchBox, el('label', { for: 'watch', text: 'Watchlist only' })),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }),
        el('div', { class: 'tabs' }, tab('board', 'Ranked board'), tab('live', 'Already trading'), tab('aside', 'Set aside'))),
      el('span', { class: 'count', id: 'row-count' }));
  }

  function sortHeader(key, label, numeric) {
    return el('th', { scope: 'col', class: numeric ? 'num' : null },
      el('button', { type: 'button', onclick: function () {
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        writeHash(); renderTable();
      } }, label + (state.sort === key ? (state.dir < 0 ? ' \u2193' : ' \u2191') : '')));
  }

  function signalCell(r) {
    var dots = el('span', { class: 'dots', 'aria-hidden': 'true' });
    var on = Math.ceil(r.signal / 20);
    for (var i = 0; i < 5; i++) dots.appendChild(el('i', { class: i < on ? 'on' : null }));
    return el('span', { class: 'signal' }, dots, String(r.signal));
  }

  function boardTable() {
    var list = sorted(filtered());
    var count = document.getElementById('row-count');
    if (count) count.textContent = list.length + ' of ' + DATA.rows.length + ' rows shown';
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or widen the filters to see the board again.' }),
        el('button', { class: 'button', type: 'button', text: 'Clear filters', onclick: function () {
          state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; state.watch = false; writeHash(); render();
        } })));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank', text: String(r.rank) }),
        el('td', { class: 'pname' },
          el('b', { text: r.name }),
          r.on_watchlist ? el('span', { class: 'badge watch', text: 'WATCHLIST' }) : null,
          el('span', { class: 'sub', text: (r.category || 'Uncategorized') + ' \u00b7 ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'chain unlisted') })),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num' }, el('span', { class: 'multiple' }, fmtMult(r.model.multiple),
          el('span', { class: 'basis', text: r.model.multiple_basis + ' \u00b7 ' + r.model.multiple_peers + ' peers' }))),
        el('td', { class: 'num' }, el('div', { class: 'implied' },
          el('span', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { text: fmtUsd(r.implied_value_usd) }))),
        el('td', { class: 'num' }, signalCell(r)));
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { text: 'Pre-token protocols ranked by implied value. Select a row for its valuation and farm plan.' }),
        el('thead', null, el('tr', null,
          sortHeader('rank', '#', true), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL', true),
          sortHeader('growth', '7d', true), sortHeader('age', 'Age', true), sortHeader('multiple', 'Multiple', true),
          sortHeader('implied', 'Implied value', true), sortHeader('signal', 'Signal', true))),
        tbody)));
  }

  function asideTable(rows, caption, valueLabel, valueOf) {
    var tbody = el('tbody');
    rows.forEach(function (r) {
      tbody.appendChild(el('tr', { style: 'cursor:default' },
        el('td', { class: 'pname' }, el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Uncategorized') + (r.symbol ? ' \u00b7 $' + r.symbol : '') })),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: valueOf(r) }),
        el('td', null, el('span', { class: 'status', text: valueLabel })),
        el('td', null, el('span', { class: 'sub', text: r.reason }))));
    });
    var count = document.getElementById('row-count');
    if (count) count.textContent = rows.length + ' shown';
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { text: caption }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', class: 'num', text: 'TVL' }),
          el('th', { scope: 'col', class: 'num', text: valueLabel }), el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Why' }))),
        tbody)));
  }

  var drawerHost = el('div', { id: 'drawer-host' });

  function closeDetail() {
    state.selected = null;
    writeHash();
    drawerHost.textContent = '';
    renderTable();
  }

  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    renderTable();
    var recomputed = impliedOf(row);
    var steps = row.farm_steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      return at >= 0 ? { action: s.slice(0, at), tail: s.slice(at + 1) } : { action: s, tail: '' };
    });
    var drawer = el('aside', { class: 'drawer', 'aria-label': 'Details for ' + row.name },
      el('div', { class: 'drawer-head' },
        el('div', null,
          el('span', { class: 'kicker', text: 'Rank ' + row.rank + ' of ' + DATA.counts.board + (row.on_watchlist ? ' \u00b7 watchlist' : ' \u00b7 early radar') }),
          el('h2', { text: row.name }),
          el('p', { class: 'sub', text: (row.category || 'Uncategorized') + ' \u00b7 ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'chain unlisted') })),
        el('button', { class: 'close', type: 'button', text: 'Close', onclick: closeDetail })),
      el('section', null,
        el('h3', { text: 'Implied value, factor by factor' }),
        el('div', { class: 'equation' },
          el('div', { class: 'line' }, el('span', { text: 'TVL (snapshot)' }), el('b', { text: fmtFull(row.tvl_usd) })),
          el('div', { class: 'line' }, el('span', { text: 'Peer multiple (' + row.model.multiple_basis + ', ' + row.model.multiple_peers + ' peers)' }), el('b', { text: fmtMult(row.model.multiple) })),
          el('div', { class: 'line' }, el('span', { text: 'Growth factor (7d ' + fmtPct(row.change_7d) + ')' }), el('b', { text: row.model.growth_factor.toFixed(3) })),
          el('div', { class: 'line' }, el('span', { text: 'Durability factor (age ' + fmtAge(row.age_days) + ')' }), el('b', { text: row.model.durability_factor.toFixed(3) })),
          el('div', { class: 'line' }, el('span', { text: 'Breadth factor (' + (row.chains ? row.chains.length : 0) + ' chains)' }), el('b', { text: row.model.breadth_factor.toFixed(3) })),
          el('div', { class: 'line total' }, el('span', { text: 'Implied value' }), el('b', { text: fmtFull(row.implied_value_usd) }))),
        el('p', { class: 'note', text: 'This page recomputes the row as ' + fmtFull(recomputed) + (recomputed === row.implied_value_usd ? ' \u2014 the same figure board.json carries.' : ' \u2014 which differs from the board, so the data would be stale.') + ' The figure is what a launch could be worth if the protocol\u2019s record stayed as it is; the protocol records no token, which is not proof it has none or that one will come.' })),
      el('section', null,
        el('h3', { text: 'The record' }),
        el('div', { class: 'stats' },
          el('div', { class: 'stat' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
          el('div', { class: 'stat' }, el('span', { text: '7d TVL change' }), el('b', { text: fmtPct(row.change_7d) })),
          el('div', { class: 'stat' }, el('span', { text: 'Tracked since' }), el('b', { text: row.listed_at || 'unreported' })),
          el('div', { class: 'stat' }, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
          el('div', { class: 'stat' }, el('span', { text: 'Farm signal' }), el('b', { text: row.signal + ' / 100' })),
          el('div', { class: 'stat' }, el('span', { text: 'Token status' }), el('b', { text: 'none recorded' })))),
      el('section', null,
        el('h3', { text: 'Farm plan' }),
        el('ol', { class: 'steps' }, steps.map(function (s) {
          return el('li', null, s.action, s.tail ? el('span', { class: 'cost', text: s.tail }) : null);
        })),
        el('p', { class: 'note', text: 'Costs are estimates from the chain\u2019s usual gas and the position size the plan names; the protocol\u2019s own app is the only place to act on them.' })));
    drawerHost.textContent = '';
    drawerHost.appendChild(el('div', { class: 'drawer-backdrop', onclick: closeDetail }));
    drawerHost.appendChild(drawer);
  }

  var tableHost = el('div', { id: 'table-host' });
  function renderTable() {
    tableHost.textContent = '';
    if (state.tab === 'board') tableHost.appendChild(boardTable());
    else if (state.tab === 'live') tableHost.appendChild(asideTable(DATA.live, 'Already trading: these protocols have a token, so the figure is the market\u2019s own market cap, set aside from the ranking.', 'Market cap', function (r) { return fmtUsd(r.mcap_usd); }));
    else tableHost.appendChild(asideTable(DATA.products, 'Set aside: pre-token by the record, but a product of something that already trades \u2014 the largest ' + DATA.products.length + ' of ' + DATA.counts.products + '. Not ranked: there is no launch of their own to price.', 'TVL', function (r) { return fmtUsd(r.tvl_usd); }));
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('span', null, el('b', { text: 'Data. ' }), DATA.source + ', as of ' + DATA.as_of + '. The snapshot is sealed: every run of this program reads the same bytes.'),
      el('span', null, el('b', { text: 'Model. ' }), DATA.model_note),
      el('span', null, el('b', { text: 'Reading. ' }), 'A protocol \u201crecords no token\u201d on DefiLlama\u2019s record; that is not proof it has none. Bridges, wrapped and staked products, versioned pools and exchange products are set aside, not ranked.'));
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(modelStrip());
    shell.appendChild(controls());
    shell.appendChild(tableHost);
    shell.appendChild(footer());
    app.appendChild(shell);
    app.appendChild(drawerHost);
    app.setAttribute('aria-busy', 'false');
    renderTable();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.selected) closeDetail(); });
})();
