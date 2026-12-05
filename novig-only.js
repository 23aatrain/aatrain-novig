/* AAtrain Sports, Novig edition (Dec 5 2026, Aidan: "duplicate everything ... but only use Novig as the sportsbook").
   Loaded first on every page of 23aatrain.github.io/aatrain-novig. It changes what the page's own code receives, so the pages
   themselves stay copies of prop-card (re-synced every night by .github/workflows/sync.yml):
   - Data files (.json / .csv) load live from the main site (/prop-card/), so this site updates whenever that one does.
   - Your bet sheets: only rows whose book is Novig are kept (bet cards and bet history are Novig bets only).
   - Action Network sportsbook odds are replaced by Novig's own prices (pages that opt in with window.NOVIG_AN = true),
     so every "best line", edge and model gap is worked out at Novig's price.
   - Kalshi and Polymarket prices are removed. Sportsbook player-prop odds are removed.
   - NFL pre-game board: each prop is priced at Novig only; props Novig doesn't offer (at -150 or better) are dropped. */
(function () {
  'use strict';
  var BASE = location.pathname.replace(/[^/]*$/, '');          // e.g. /aatrain-novig/
  var MAIN = '/prop-card/';
  var realFetch = window.fetch.bind(window);
  var isNovig = function (s) { return /novig/i.test(String(s || '')); };
  var jsonRes = function (obj) { return new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } }); };

  // ---------- CSV ----------
  function csvParse(t) {
    var rows = [], r = [], f = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); rows.push(r); r = []; f = ''; }
      else f += c;
    }
    if (f !== '' || r.length) { r.push(f); rows.push(r); }
    return rows;
  }
  var csvCell = function (v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function novigRowsOnly(text) {
    var rows = csvParse(text); if (!rows.length) return text;
    var hi = -1, bi = -1;
    for (var k = 0; k < Math.min(rows.length, 5) && bi < 0; k++) {
      rows[k].forEach(function (h, j) { if (bi < 0 && /^\s*(book|sportsbook)\s*$/i.test(h)) { bi = j; hi = k; } });
    }
    var notes = false;
    if (bi < 0) {   // no book column: a bet log whose notes start with the book ("Novig, odds -102. Final: ...")
      rows[0].forEach(function (h, j) { if (bi < 0 && /^\s*notes?\s*$/i.test(h)) { bi = j; hi = 0; notes = true; } });
      if (bi < 0 || !rows.slice(1).some(function (r) { return /^\s*(novig|fanduel|betmgm|caesars|fanatics|kalshi|draftkings|thescore)\b/i.test(r[bi] || ''); })) return text;   // not a bet list
    }
    var ok = function (r) { return notes ? /^\s*novig\b/i.test(r[bi] || '') : isNovig(r[bi]); };
    var head = rows[hi], data = rows.slice(hi + 1), kept = data.filter(ok);
    // A feed whose first row also carries the card's week / update time (NFL card): keep that row with its bet blanked, so the page still loads.
    if (data.length && !ok(data[0]) && head.some(function (h) { return /^\s*(updated|rec_w)\s*$/i.test(h); })) {
      var stub = data[0].map(function (v, j) { return /^\s*(player|bet|fight|matchup|game|team|side|line|stat|odds|book|sportsbook|expert|stake|result|key)\s*$/i.test(head[j]) ? '' : v; });
      kept.unshift(stub);
    }
    var keep = rows.slice(0, hi + 1).concat(kept);
    return keep.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
  }

  // ---------- Novig (public, no sign-in) ----------
  var NV = 'https://api.novig.us/nbx/v1';
  var NV_LEAGUE = { ncaaf: 'NCAAF', nfl: 'NFL', ncaab: 'NCAAB', nba: 'NBA', nhl: 'NHL' };
  var nvLists = {}, nvEvents = {};
  var norm = function (s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var teamNames = function (t) { return [t.display_name, t.full_name, t.location, t.short_name, t.nickname].filter(Boolean).map(norm); };
  var NV_ALIAS = { 'connecticut': 'uconn', 'southern mississippi': 'southern miss' };
  function sameTeam(t, name, symbol) {
    var n = norm(name), s = norm(symbol), names = teamNames(t);
    if (s && norm(t.abbr) === s) return true;
    return names.some(function (x) { return x && (x === n || (n.length > 3 && (x.indexOf(n + ' ') === 0 || n.indexOf(x + ' ') === 0))); });
  }
  function nvScore(t, name, symbol) {
    var n = norm(name), s = norm(symbol), names = teamNames(t), a = NV_ALIAS[n];
    if ((s && norm(t.abbr) === s) || names.indexOf(n) >= 0 || (a && names.indexOf(a) >= 0)) return 1000;
    var best = 0;
    names.forEach(function (x) { if (x && n.length > 3 && (x.indexOf(n + ' ') === 0 || n.indexOf(x + ' ') === 0)) best = Math.max(best, Math.min(x.length, n.length)); });
    return best || (sameTeam(t, name, symbol) ? 1 : 0);
  }
  function teamFor(g, c) {
    if (!c) return null; var best = null, bs = 0;
    g.teams.forEach(function (t) { var sc = nvScore(t, c.name, c.symbol || c.shortName); if (sc > bs) { best = t; bs = sc; } });
    return best;
  }
  function findEvent(list, g) {
    var t0 = Date.parse(g.start_time), away = g.teams.find(function (t) { return t.id === g.away_team_id; }), home = g.teams.find(function (t) { return t.id === g.home_team_id; });
    if (!away || !home) return null;
    var best = null, bsc = 0;
    list.forEach(function (e) {
      if (Math.abs(Date.parse(e.scheduledStart) - t0) > 3 * 3600e3) return;
      var sc = 0;
      if (e.awayTeam && sameTeam(away, e.awayTeam.displayName, e.awayTeam.symbol)) sc++;
      if (e.homeTeam && sameTeam(home, e.homeTeam.displayName, e.homeTeam.symbol)) sc++;
      if (sc > bsc) { best = e; bsc = sc; }
    });
    return best;
  }
  function getJ(u) { return realFetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function novigList(lg) {
    var c = nvLists[lg]; if (c && Date.now() - c.at < 5 * 60e3) return c.p;
    var p = getJ(NV + '/events/league-list?league=' + NV_LEAGUE[lg]).then(function (j) { return Array.isArray(j) ? j : (j.events || []); }).catch(function () { return []; });
    nvLists[lg] = { at: Date.now(), p: p }; return p;
  }
  function novigEvent(id) {
    var c = nvEvents[id]; if (c && Date.now() - c.at < 60e3) return c.p;
    var p = Promise.all([getJ(NV + '/event-details/' + id + '/markets'), getJ(NV + '/event-details/' + id + '/markets/state')]).then(function (x) {
      var m = x[0], s = x[1], flat = [];
      (m.markets || []).forEach(function (mk) { (mk.outcomes || []).forEach(function (o) { flat.push({ type: mk.type, desc: o.description, comp: o.competitorId, mkComp: mk.competitorId, pid: mk.playerId }); }); });
      var av = (s.outcomes && s.outcomes.available) || [];
      if (av.length !== flat.length) return null;
      flat.forEach(function (f, i) { f.ask = av[i] == null ? null : parseFloat(av[i]); });
      return { outcomes: flat, competitors: m.competitors || {} };
    }).catch(function () { return null; });
    nvEvents[id] = { at: Date.now(), p: p }; return p;
  }
  var am = function (p) { return Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p); };
  // One game's Novig prices in Action Network's shape: {event:{spread,total,moneyline,core_bet_type_6_team_score}, firsthalf:{...}}
  function toAN(nv, g, live) {
    var home = g.teams.find(function (t) { return t.id === g.home_team_id; }), away = g.teams.find(function (t) { return t.id === g.away_team_id; });
    var per = {};
    ['', '_1H'].forEach(function (suf) {
      var sp = [], tot = [], ml = [], tt = [];
      nv.outcomes.forEach(function (o) {
        if (o.pid || o.ask == null || !(o.ask >= 0.05 && o.ask <= 0.95)) return;
        var base = { odds: am(o.ask), is_live: live, _ask: o.ask }, m;
        if (o.type === 'TOTAL' + suf) {
          if ((m = /^(over|under)\s+(\d+(?:\.\d+)?)/i.exec(o.desc || ''))) tot.push(Object.assign(base, { side: m[1].toLowerCase(), value: parseFloat(m[2]) }));
          return;
        }
        var c = nv.competitors[o.comp || o.mkComp], t = teamFor(g, c); if (t !== home && t !== away) return;
        var side = t === home ? 'home' : 'away';
        if (o.type === 'MONEY' + suf) ml.push(Object.assign(base, { team_id: t.id, side: side }));
        else if (o.type === 'SPREAD' + suf) { if ((m = /([+-]?\d+(?:\.\d+)?)\s*$/.exec(o.desc || ''))) sp.push(Object.assign(base, { team_id: t.id, side: side, value: parseFloat(m[1]) })); }
        else if (o.type === 'TEAM_TOTAL' + suf) { if ((m = /^(over|under)\s+(\d+(?:\.\d+)?)/i.exec(o.desc || ''))) tt.push(Object.assign(base, { team_id: t.id, side: m[1].toLowerCase(), value: parseFloat(m[2]) })); }
      });
      // main line first (the pair priced closest to even), then the alternates, so pages that read the first price get Novig's main line
      var mainFirst = function (arr, key) {
        var by = {}; arr.forEach(function (x) { var k = key(x); (by[k] = by[k] || []).push(x); });
        var score = function (k) { var xs = by[k]; return xs.length >= 2 ? Math.abs(xs[0]._ask - 0.5) : 9; };
        var ks = Object.keys(by).sort(function (a, b) { return score(a) - score(b); });
        return ks.reduce(function (out, k) { return out.concat(by[k]); }, []);
      };
      sp = mainFirst(sp, function (x) { return x.side === 'home' ? x.value : -x.value; });
      tot = mainFirst(tot, function (x) { return x.value; });
      tt = mainFirst(tt, function (x) { return x.team_id + '|' + x.value; });
      [sp, tot, ml, tt].forEach(function (a) { a.forEach(function (x) { delete x._ask; }); });
      if (sp.length || tot.length || ml.length || tt.length) per[suf ? 'firsthalf' : 'event'] = { spread: sp, total: tot, moneyline: ml, core_bet_type_6_team_score: tt };
    });
    return per;
  }
  function limit(n, items, fn) {
    var i = 0, run = function () { if (i >= items.length) return Promise.resolve(); var it = items[i++]; return Promise.resolve(fn(it)).catch(function () {}).then(run); };
    var ws = []; for (var k = 0; k < Math.min(n, items.length); k++) ws.push(run()); return Promise.all(ws);
  }
  function novigScoreboard(lg, ids, j) {
    var games = (j && j.games) || []; if (!games.length) return Promise.resolve(j);
    return novigList(lg).then(function (list) {
      return limit(6, games, function (g) {
        g.markets = {};
        if (!g.teams || /^(complete|closed|cancelled|postponed)$/.test(g.status || g.real_status || '')) return;
        var ev = findEvent(list, g); if (!ev) return;
        var live = /^(inprogress|in_progress|halftime)$/.test(g.status || g.real_status || '');
        return novigEvent(ev.eventId || ev.id).then(function (nv) {
          if (!nv) return; var per = toAN(nv, g, live);
          ids.forEach(function (b) { g.markets[b] = per; });
        });
      });
    }).then(function () { (j.games || []).forEach(function (g) { delete g.odds; }); return j; });
  }

  // ---------- NFL pre-game board: Novig prices only ----------
  var ORDER = ['bet', 'profitable', 'no edge', 'model disagrees', 'negative', 'no model', 'no price'];
  function pregameNovig(d) {
    (d.games || []).forEach(function (g) {
      g.props = (g.props || []).filter(function (p) { return p.venues && p.venues.novig; }).map(function (p) {
        var nb = p.venues.novig;
        p.best = nb; p.venues = { novig: nb, kalshi: null, book: null }; p.price_ok = nb.odds >= -150;
        if (/^(bet|profitable|negative|no price)$/.test(p.status)) {
          var e = nb.edge;
          p.status = e == null ? 'no model' : e > 0 ? (p.status === 'bet' ? 'bet' : 'profitable') : 'negative';
        }
        return p;
      }).sort(function (a, b) { return (ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) || (((b.best || {}).edge || -9) - ((a.best || {}).edge || -9)); });
      g.other_props = [];   // analysts' picks at sportsbook prices: Novig price unknown, so left off
    });
    d.venues_note = 'Novig edition: every prop is priced at Novig only (its ask when the board was built; no fee before kickoff). Props Novig did not offer at -150 or better are left off.';
    return d;
  }

  // ---------- the fetch wrapper ----------
  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : (input && input.url) || String(input);
    var u; try { u = new URL(raw, location.href); } catch (e) { return realFetch(input, init); }
    var h = u.hostname, path = u.pathname;
    // live data from the main site
    if (u.origin === location.origin && path.indexOf(BASE) === 0 && /\.(json|csv)$/i.test(path) && BASE !== MAIN) {
      u.pathname = MAIN + path.slice(BASE.length);
      if (/\/nfl-data\/pregame\.json$/i.test(u.pathname)) return realFetch(u.toString(), init).then(function (r) { return r.ok ? r.json().then(function (d) { return jsonRes(pregameNovig(d)); }) : r; });
      if (/\.csv$/i.test(u.pathname)) return realFetch(u.toString(), init).then(function (r) { return r.ok ? r.text().then(function (t) { return new Response(novigRowsOnly(t), { status: 200, headers: { 'content-type': 'text/csv' } }); }) : r; });
      return realFetch(u.toString(), init);
    }
    // no Kalshi, no Polymarket
    if (h === 'raw.githubusercontent.com' && /kalshi/i.test(path)) return Promise.resolve(jsonRes({ updated: null, games: [], props: [], markets: [] }));
    if (/polymarket\.com$/.test(h)) return Promise.resolve(jsonRes(/prices-history/.test(path) ? { history: [] } : []));
    // your bet sheets: Novig bets only
    if (h === 'docs.google.com' && /\/spreadsheets\//.test(path)) return realFetch(input, init).then(function (r) { return r.ok ? r.text().then(function (t) { return new Response(novigRowsOnly(t), { status: 200, headers: { 'content-type': 'text/csv' } }); }) : r; });
    if (h === 'api.actionnetwork.com') {
      // sportsbook player-prop odds: none
      if (/\/web\/v2\/scoreboard\/[a-z]+\/markets/.test(path)) return Promise.resolve(jsonRes({ markets: {} }));
      // sportsbook game odds -> Novig's prices (pages that opt in)
      var m = /\/web\/v2\/scoreboard\/(ncaaf|nfl|ncaab|nba|nhl)$/.exec(path);
      if (m && window.NOVIG_AN && u.searchParams.get('bookIds')) {
        var ids = u.searchParams.get('bookIds').split(',').filter(Boolean);
        return realFetch(input, init).then(function (r) { return r.ok ? r.json().then(function (j) { return novigScoreboard(m[1], ids, j); }).then(jsonRes) : r; });
      }
      if (m && u.searchParams.get('bookIds')) {   // other pages: games, scores and analysts' picks only, no sportsbook prices
        return realFetch(input, init).then(function (r) { return r.ok ? r.json().then(function (j) { (j.games || []).forEach(function (g) { g.markets = {}; delete g.odds; }); return jsonRes(j); }) : r; });
      }
    }
    return realFetch(input, init);
  };

  // pictures added to the main site after the last nightly copy: load them from there
  document.addEventListener('error', function (e) {
    var el = e.target; if (!el || el.tagName !== 'IMG' || el.dataset.nvRetry) return;
    var u; try { u = new URL(el.getAttribute('src'), location.href); } catch (x) { return; }
    if (u.origin !== location.origin || u.pathname.indexOf(BASE) !== 0 || BASE === MAIN) return;
    el.dataset.nvRetry = '1'; u.pathname = MAIN + u.pathname.slice(BASE.length); el.src = u.toString();
  }, true);
})();

// "Novig edition" strip under the menu, so older help notes that name other books read in context.
(function () {
  try { if (window.self !== window.top) return; } catch (e) { return; }
  var add = function () {
    if (document.getElementById('nvBar')) return;
    var b = document.createElement('div'); b.id = 'nvBar';
    b.setAttribute('style', 'background:#0b1f17;color:#c9f5df;border-bottom:1px solid #1f5c43;font:600 13px/1.35 "Barlow",system-ui,sans-serif;padding:6px 12px;text-align:center');
    b.textContent = 'Novig edition: every price, edge and bet on this site is Novig only. Notes that mention other books come from the main site.';
    var nav = document.querySelector('.sn'); if (nav && nav.parentNode) nav.parentNode.insertBefore(b, nav.nextSibling); else document.body.insertBefore(b, document.body.firstChild);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();
