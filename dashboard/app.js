// Token Radar dashboard — dark terminal build.
// Reads window.RADAR (written beside dashboard/ by main.ts) and renders the ranked
// board, filters, model explainer, sandbox and per-protocol detail. No network:
// every value on screen comes from data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var root = document.getElementById('board');
  if (!DATA || !root) {
    if (root) root.setAttribute('aria-busy', 'false');
    return;
  }

  var model = DATA.model || {};
  var state = {
    q: '', category: 'all', chain: 'all', tab: 'pre-token',
    sort: 'implied', dir: -1, selected: null,
    gw: model.growth_weight, ms: 1, sandbox: false
  };

  // ---------- formatting ----------
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '×' + n.toFixed(2);
  }

  // ---------- model arithmetic (same function board.json was built with) ----------
  function clampGrowth(change) {
    var g = (change === null || change === undefined) ? 0 : change;
    return Math.min(model.growth_cap, Math.max(model.growth_floor, g));
  }
  function growthMult(change, weight) {
    return 1 + (clampGrowth(change) / 100) * weight;
  }
  function maturityMult(age) {
    var a = (age === null || age === undefined) ? model.unknown_age_days : age;
    return model.maturity_floor + (Math.min(Math.max(a, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  }
  function baseMultipleFor(row) {
    if (row.base_multiple !== null && row.base_multiple !== undefined) return row.base_multiple;
    var comp = (DATA.comps || []).filter(function (c) { return c.category === row.category; })[0];
    if (comp) return comp.multiple;
    return model.fallback_multiple;
  }
  function impliedOf(row, opts) {
    var o = opts || {};
    var weight = (o.gw === undefined) ? model.growth_weight : o.gw;
    var scale = (o.ms === undefined) ? 1 : o.ms;
    var v = row.tvl_usd * baseMultipleFor(row) * scale * growthMult(row.change_7d, weight) * maturityMult(row.age_days);
    return Math.max(1, Math.round(v));
  }
  function displayImplied(row) {
    return state.sandbox ? impliedOf(row, { gw: state.gw, ms: state.ms }) : row.implied_value_usd;
  }

  // ---------- farm plan (same derivation as board.json: category, TVL, age) ----------
  function chainOf(p) { return (p.chains && p.chains.length > 0) ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
      return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0)
      return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0)
      return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0)
      return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0)
      return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0)
      return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0)
      return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0)
      return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0)
      return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0)
      return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + ' Hold the position and check the protocol page again later.';
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // ---------- URL hash state ----------
  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q') !== null) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab') === 'live' || params.get('tab') === 'pre-token') state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('dir') === 'asc' || params.get('dir') === 'desc') state.dir = params.get('dir') === 'asc' ? 1 : -1;
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied' || state.dir !== -1) { params.set('sort', state.sort); params.set('dir', state.dir < 0 ? 'desc' : 'asc'); }
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    var url = next ? '#' + next : window.location.pathname + window.location.search;
    window.history.replaceState(null, '', url);
  }

  // ---------- DOM helpers ----------
  function h(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function $(id) { return document.getElementById(id); }

  // ---------- filtering & sorting ----------
  function matches(row, q) {
    if (state.category !== 'all' && row.category !== state.category) return false;
    if (state.chain !== 'all' && !(row.chains || []).some(function (c) { return c === state.chain; })) return false;
    if (!q) return true;
    var hay = [row.name, row.slug, row.category, (row.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var list = (state.tab === 'pre-token' ? DATA.rows : DATA.live).filter(function (r) { return matches(r, q); });
    return list;
  }
  var SORT_DEFAULT_DIR = { rank: 1, age: 1, name: 1, implied: -1, tvl: -1, growth: -1, multiple: -1, mcap: -1 };
  function sortValue(row, key) {
    if (key === 'name') return (row.name || '').toLowerCase();
    if (key === 'tvl') return row.tvl_usd;
    if (key === 'growth') return (row.change_7d === null || row.change_7d === undefined) ? -Infinity : row.change_7d;
    if (key === 'age') return (row.age_days === null || row.age_days === undefined) ? Infinity : row.age_days;
    if (key === 'multiple') return (row.base_multiple === null || row.base_multiple === undefined) ? -Infinity : row.base_multiple;
    if (key === 'mcap') return (row.mcap_usd === null || row.mcap_usd === undefined) ? -Infinity : row.mcap_usd;
    if (key === 'rank') return (row.rank === null || row.rank === undefined) ? Infinity : row.rank;
    return displayImplied(row);
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av = sortValue(a, key), bv = sortValue(b, key);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      var as = a.slug || '', bs = b.slug || '';
      return as < bs ? -1 : as > bs ? 1 : 0;
    });
  }
  function setSort(key) {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = SORT_DEFAULT_DIR[key] || -1; }
    writeHash();
    render();
  }

  // ---------- static sections ----------
  function fillHeader() {
    $('as-of').textContent = DATA.as_of || '—';
    $('model-ver').textContent = DATA.model_version || (model.version || '—');
    $('stat-watch').textContent = String(DATA.watchlist_size) + ' / ' + String(DATA.watchlist_size);
    $('stat-board').textContent = String(DATA.board_size);
    $('stat-total').textContent = fmtUsd(DATA.stats ? DATA.stats.total_implied_usd : null);
    $('stat-comps').textContent = String(DATA.comps_pool_size) + ' live-token peers';
    $('formula').textContent = 'implied = round( tvl_usd × category_multiple × (1 + clamp(change_7d, ' +
      model.growth_floor + ', ' + model.growth_cap + ') / 100 × ' + model.growth_weight +
      ') × (' + model.maturity_floor + ' + min(age_days, ' + model.maturity_days + ') / ' +
      model.maturity_days + ' × ' + model.maturity_range + ') )';
  }
  function fillSelects() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var catSel = $('category');
    cats.forEach(function (c) {
      var o = h('option', null, c); o.value = c;
      if (c === state.category) o.selected = true;
      catSel.appendChild(o);
    });
    var chains = Array.from(new Set([].concat(DATA.rows, DATA.live || []).reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var chainSel = $('chain');
    chains.forEach(function (c) {
      var o = h('option', null, c); o.value = c;
      if (c === state.chain) o.selected = true;
      chainSel.appendChild(o);
    });
  }
  function fillComps() {
    var body = $('comps-rows');
    body.textContent = '';
    (DATA.comps || []).forEach(function (c) {
      var tr = h('tr');
      tr.appendChild(h('td', null, c.category));
      tr.appendChild(h('td', 'num', String(c.n)));
      tr.appendChild(h('td', 'num', fmtMult(c.median)));
      tr.appendChild(h('td', 'num', fmtMult(c.p25) + ' – ' + fmtMult(c.p75)));
      tr.appendChild(h('td', 'num', fmtMult(c.multiple)));
      body.appendChild(tr);
    });
    if (!DATA.comps || DATA.comps.length === 0) {
      var tr = h('tr');
      tr.appendChild(h('td', 'sub', 'No comps data in this snapshot.'));
      body.appendChild(tr);
    }
  }
  function fillWorked() {
    var box = $('worked');
    box.textContent = '';
    var top = (DATA.rows || []).slice().sort(function (a, b) { return (a.rank || Infinity) - (b.rank || Infinity); })[0];
    if (!top) { box.appendChild(h('p', 'sub', 'No rows in this snapshot.')); return; }
    var gm = growthMult(top.change_7d, model.growth_weight);
    var mm = maturityMult(top.age_days);
    var recomputed = impliedOf(top);
    var bm = baseMultipleFor(top);
    var bmText = isFinite(bm) ? bm.toFixed(2) : 'n/a';
    var eq = [
      ['Protocol', top.name + ' (rank ' + top.rank + ', ' + (top.category || 'Other') + ')'],
      ['TVL', fmtUsd(top.tvl_usd)],
      ['Category multiple', fmtMult(bm) + ' — comps median for ' + (top.category || 'Other')],
      ['7d change', fmtPct(top.change_7d) + ' → growth multiplier ' + gm.toFixed(4)],
      ['Age', fmtAge(top.age_days) + ' → maturity multiplier ' + mm.toFixed(4)],
      ['Product', fmtUsd(top.tvl_usd) + ' × ' + bmText + ' × ' + gm.toFixed(4) + ' × ' + mm.toFixed(4)],
      ['Implied value (recomputed)', fmtUsd(recomputed)]
    ];
    eq.forEach(function (pair) {
      var div = h('div');
      div.appendChild(h('span', null, pair[0]));
      div.appendChild(h('b', 'num', pair[1]));
      box.appendChild(div);
    });
    var verdict = h('div');
    verdict.appendChild(h('span', null, 'Board value'));
    var vb = h('b', 'num ' + (recomputed === top.implied_value_usd ? 'match' : 'mismatch'),
      fmtUsd(top.implied_value_usd) + (recomputed === top.implied_value_usd ? ' — matches' : ' — differs'));
    verdict.appendChild(vb);
    box.appendChild(verdict);
  }
  function fillDist(el, buckets, label) {
    el.textContent = '';
    var list = buckets || [];
    var max = 1;
    list.forEach(function (b) { if (b.count > max) max = b.count; });
    list.forEach(function (b) {
      var row = h('div', 'dist-row');
      row.appendChild(h('span', 'dist-label', b.label));
      var track = h('div', 'dist-track');
      var bar = h('i');
      bar.style.width = Math.max(1, Math.round((b.count / max) * 100)) + '%';
      track.appendChild(bar);
      row.appendChild(track);
      row.appendChild(h('span', 'dist-count', String(b.count)));
      el.appendChild(row);
    });
    el.setAttribute('aria-label', label + ': ' + list.map(function (b) { return b.label + ' ' + b.count; }).join(', '));
    if (list.length === 0) el.appendChild(h('p', 'sub', 'No distribution data in this snapshot.'));
  }

  // ---------- board table ----------
  function sortButton(key, label) {
    var btn = h('button', null, label);
    btn.type = 'button';
    btn.addEventListener('click', function () { setSort(key); });
    return btn;
  }
  function renderHead() {
    var thead = document.querySelector('#board-table thead');
    thead.textContent = '';
    var tr = h('tr');
    var cols;
    if (state.tab === 'pre-token') {
      cols = [['rank', 'Rank'], ['name', 'Protocol'], ['tvl', 'TVL'], ['growth', '7d'], ['age', 'Age'], ['implied', 'Implied value'], ['multiple', 'Multiple'], [null, 'Token']];
    } else {
      cols = [[null, 'Status'], ['name', 'Protocol'], ['tvl', 'TVL'], ['growth', '7d'], ['mcap', 'Market cap'], [null, 'Token']];
    }
    cols.forEach(function (col) {
      var th = h('th');
      th.scope = 'col';
      if (col[0]) {
        th.appendChild(sortButton(col[0], col[1]));
        if (state.sort === col[0]) th.setAttribute('aria-sort', state.dir < 0 ? 'descending' : 'ascending');
      } else {
        th.textContent = col[1];
      }
      tr.appendChild(th);
    });
    thead.appendChild(tr);
    $('board-table').querySelector('caption').textContent = state.tab === 'pre-token'
      ? 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.'
      : 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.';
  }
  function cellNum(text, extraCls) {
    return h('td', 'num' + (extraCls ? ' ' + extraCls : ''), text);
  }
  function nameCell(r) {
    var td = h('td');
    var wrap = h('div', 'name');
    wrap.appendChild(h('b', null, r.name));
    wrap.appendChild(h('span', 'sub', (r.category || 'Other') + ' on ' + ((r.chains && r.chains.length) ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain')));
    td.appendChild(wrap);
    return td;
  }
  function growthCell(r) {
    var cls = (r.change_7d === null || r.change_7d === undefined) ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
    return cellNum(fmtPct(r.change_7d), cls);
  }
  function renderRows() {
    var list = sortedRows(filteredRows());
    var tbody = $('rows');
    tbody.textContent = '';
    var empty = $('empty');
    empty.hidden = list.length > 0;
    $('count').textContent = state.tab === 'pre-token'
      ? list.length + ' rows shown'
      : list.length + ' live-token protocols';
    if (list.length === 0) return;
    var maxImplied = 1;
    list.forEach(function (r) { var v = displayImplied(r); if (v > maxImplied) maxImplied = v; });
    list.forEach(function (r) {
      var tr = h('tr');
      tr.tabIndex = 0;
      tr.setAttribute('data-selected', state.selected === r.slug ? 'true' : 'false');
      if (state.tab === 'pre-token') {
        tr.appendChild(cellNum(String(r.rank)));
        tr.appendChild(nameCell(r));
        tr.appendChild(cellNum(fmtUsd(r.tvl_usd)));
        tr.appendChild(growthCell(r));
        tr.appendChild(cellNum(fmtAge(r.age_days)));
        var impliedTd = h('td');
        var wrap = h('div', 'implied');
        var bar = h('div', 'bar'); bar.setAttribute('aria-hidden', 'true');
        var fill = h('i');
        fill.style.width = Math.max(3, Math.round((displayImplied(r) / maxImplied) * 100)) + '%';
        bar.appendChild(fill);
        wrap.appendChild(bar);
        wrap.appendChild(h('span', 'num', fmtUsd(displayImplied(r))));
        impliedTd.appendChild(wrap);
        tr.appendChild(impliedTd);
        tr.appendChild(cellNum(fmtMult(baseMultipleFor(r))));
        var statusTd = h('td');
        statusTd.appendChild(h('span', 'status', 'no token'));
        tr.appendChild(statusTd);
        tr.addEventListener('click', function () { openDetail(r.slug); });
        tr.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); }
        });
      } else {
        tr.appendChild(cellNum('live'));
        tr.appendChild(nameCell(r));
        tr.appendChild(cellNum(fmtUsd(r.tvl_usd)));
        tr.appendChild(growthCell(r));
        tr.appendChild(cellNum(fmtUsd(r.mcap_usd)));
        var statusTd = h('td');
        statusTd.appendChild(h('span', 'status live', 'already trades'));
        tr.appendChild(statusTd);
      }
      tbody.appendChild(tr);
    });
  }

  // ---------- detail dialog ----------
  var dialog = $('detail');
  dialog.addEventListener('close', function () {
    if (state.selected) { state.selected = null; writeHash(); renderRows(); }
  });
  $('detail-close').addEventListener('click', function () { dialog.close(); });
  function openDetail(slug) {
    var row = (DATA.rows || []).filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    $('detail-kicker').textContent = 'Rank ' + row.rank + ' of ' + DATA.board_size;
    $('detail-title').textContent = row.name;
    $('detail-sub').textContent = (row.category || 'Other') + ' on ' + ((row.chains && row.chains.length) ? row.chains.join(', ') : 'an unnamed chain');
    var gm = growthMult(row.change_7d, model.growth_weight);
    var mm = maturityMult(row.age_days);
    var recomputed = impliedOf(row);
    var eq = $('detail-equation');
    eq.textContent = '';
    [
      ['TVL', fmtUsd(row.tvl_usd)],
      ['Category multiple (' + (row.category || 'Other') + ')', fmtMult(baseMultipleFor(row))],
      ['7d change', fmtPct(row.change_7d) + ' → growth × ' + gm.toFixed(4)],
      ['Age', fmtAge(row.age_days) + ' → maturity × ' + mm.toFixed(4)],
      ['Implied value', fmtUsd(row.implied_value_usd)]
    ].forEach(function (pair) {
      var div = h('div');
      div.appendChild(h('span', null, pair[0]));
      div.appendChild(h('b', 'num', pair[1]));
      eq.appendChild(div);
    });
    $('detail-check').textContent = 'Model ' + (DATA.model_version || '') + ': recomputing this row gives ' + fmtUsd(recomputed) +
      (recomputed === row.implied_value_usd ? ', the same number the board carries.' : ', which differs from the board value — the data may be stale.') +
      ' This is an estimate, not a price.' +
      (state.sandbox ? ' Sandbox is on: the table shows sandbox-preview values.' : '');
    var steps = $('detail-steps');
    steps.textContent = '';
    farmSteps(row).forEach(function (s) {
      var at = s.indexOf(' Cost: ');
      var li = h('li');
      li.appendChild(h('b', null, at >= 0 ? s.slice(0, at) : s));
      li.appendChild(h('span', 'cost', at >= 0 ? s.slice(at + 1) : ''));
      steps.appendChild(li);
    });
    if (!dialog.open) dialog.showModal();
    renderRows();
  }

  // ---------- sandbox ----------
  var gwInput = $('gw'), msInput = $('ms');
  function syncSandbox() {
    state.gw = parseFloat(gwInput.value);
    state.ms = parseFloat(msInput.value);
    state.sandbox = (state.gw !== model.growth_weight) || (state.ms !== 1);
    $('gw-out').textContent = state.gw.toFixed(2);
    $('ms-out').textContent = state.ms.toFixed(2) + '×';
    $('sandbox-note').hidden = !state.sandbox;
    renderRows();
  }
  gwInput.addEventListener('input', syncSandbox);
  msInput.addEventListener('input', syncSandbox);
  $('sandbox-reset').addEventListener('click', function () {
    gwInput.value = String(model.growth_weight);
    msInput.value = '1';
    syncSandbox();
  });

  // ---------- controls ----------
  var qInput = $('q');
  qInput.addEventListener('input', function () { state.q = qInput.value; writeHash(); renderRows(); });
  $('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderRows(); });
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderRows(); });
  $('sort').addEventListener('change', function (e) {
    var key = e.target.value;
    state.sort = key;
    state.dir = SORT_DEFAULT_DIR[key] || -1;
    writeHash();
    render();
  });
  function setTab(tab) {
    state.tab = tab;
    $('tab-pre').setAttribute('aria-pressed', tab === 'pre-token' ? 'true' : 'false');
    $('tab-live').setAttribute('aria-pressed', tab === 'live' ? 'true' : 'false');
    if (tab === 'live' && (state.sort === 'implied' || state.sort === 'multiple' || state.sort === 'age' || state.sort === 'rank')) {
      state.sort = 'tvl'; state.dir = -1;
    }
    writeHash();
    render();
  }
  $('tab-pre').addEventListener('click', function () { setTab('pre-token'); });
  $('tab-live').addEventListener('click', function () { setTab('live'); });
  $('clear-filters').addEventListener('click', function () {
    state.q = ''; state.category = 'all'; state.chain = 'all';
    qInput.value = ''; $('category').value = 'all'; $('chain').value = 'all';
    writeHash();
    renderRows();
  });

  // ---------- render ----------
  function render() {
    renderHead();
    renderRows();
    $('sort').value = state.sort;
    root.setAttribute('aria-busy', 'false');
    if (state.selected) {
      var row = (DATA.rows || []).filter(function (r) { return r.slug === state.selected; })[0];
      if (row && !dialog.open) openDetail(state.selected);
    }
  }

  // ---------- init ----------
  readHash();
  // A hash can ask for the live tab with a pre-token-only sort key; normalize it
  // before the first render so the live table never sorts on a missing column.
  if (state.tab === 'live' && (state.sort === 'implied' || state.sort === 'multiple' || state.sort === 'age' || state.sort === 'rank')) {
    state.sort = 'tvl'; state.dir = -1;
  }
  qInput.value = state.q;
  $('tab-pre').setAttribute('aria-pressed', state.tab === 'pre-token' ? 'true' : 'false');
  $('tab-live').setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
  gwInput.value = String(model.growth_weight);
  msInput.value = '1';
  $('gw-out').textContent = Number(model.growth_weight).toFixed(2);
  $('ms-out').textContent = '1.00×';
  fillHeader();
  fillSelects();
  fillComps();
  fillWorked();
  fillDist($('dist-implied'), DATA.dist ? DATA.dist.implied_buckets : null, 'Implied value distribution');
  fillDist($('dist-tvl'), DATA.dist ? DATA.dist.tvl_buckets : null, 'TVL distribution');
  render();
  window.addEventListener('hashchange', function () {
    var prev = state.selected;
    readHash();
    qInput.value = state.q;
    $('category').value = state.category;
    $('chain').value = state.chain;
    $('sort').value = state.sort;
    if (state.selected && state.selected !== prev) render();
    else if (!state.selected && dialog.open) dialog.close();
    else renderRows();
  });
})();
