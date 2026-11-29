/* 2026 地方選舉地圖：縣市 → 鄉鎮市區 → 村里 三層下鑽 */
const PARTY = {
  '中國國民黨': '#1f5fae', '民主進步黨': '#1a9641', '台灣民眾黨': '#27b5b8',
  '時代力量': '#e6b400', '台灣基進': '#a6432a', '無': '#7f7f7f',
};
const OTHER = '#8e5ea2', NODATA = '#e4e4de';
const SHORT = { '中國國民黨': '國民黨', '民主進步黨': '民進黨', '台灣民眾黨': '民眾黨', '無': '無黨籍' };
const ELECTION = { mayor: '縣市長', township: '鄉鎮市區長', village: '村里長' };
const LEVEL = { county: '縣市', town: '鄉鎮市區', village: '村里' };
const CODE = { county: 'COUNTYCODE', town: 'TOWNCODE', village: 'VILLCODE' };
const LEVELS = { mayor: ['county', 'town', 'village'], township: ['town', 'village'], village: ['village'] };
const KINMEN = '09020', MATSU = '09007';
// 金門縣含烏坵（距金門本島約 130 公里），縣內檢視時只對焦金門本島
const FITBOX = { [KINMEN]: [118.13, 24.36, 118.52, 24.56] };
const turnoutScale = d3.scaleLinear().domain([45, 85]).range(['#f3eef8', '#4a1486']).clamp(true);

const st = { election: 'mayor', level: 'county', metric: 'party', view: null, hover: null, sel: null };
let topo, R, F = {}, cache = new Map();

const svg = d3.select('#map'), root = svg.append('g');
const zoom = d3.zoom().scaleExtent([1, 40]).on('zoom', e => root.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);
const fmt = d3.format(','), pct = v => v.toFixed(2) + '%';
const partyColor = p => PARTY[p] || OTHER;
const partyName = p => SHORT[p] || p;

Promise.all([d3.json('data/tw.topo.json'), d3.json('data/results.json')]).then(([t, r]) => {
  topo = t; R = r;
  for (const lv of ['county', 'town', 'village']) F[lv] = topojson.feature(topo, topo.objects[lv]).features;
  d3.select('#loading').remove();
  bind(); update();
  window.addEventListener('resize', () => draw());
}).catch(e => { d3.select('#loading').text('資料載入失敗：' + e.message); });

/* ---------- 資料 ---------- */
function unit(code, election = st.election, level = st.level) {
  const key = election + level + code;
  if (cache.has(key)) return cache.get(key);
  const u = R[election][level] && R[election][level][code];
  let out = null;
  if (u) {
    const rows = R[election].cands[u.c]
      .map((c, i) => ({ no: c[0], name: c[1], party: c[2], votes: u.s[i], share: u.v ? u.s[i] / u.v * 100 : 0 }))
      .sort((a, b) => b.votes - a.votes || a.no - b.no);
    out = {
      rows, electors: u.e, ballots: u.b, valid: u.v, multi: !!u.m,
      turnout: u.e ? u.b / u.e * 100 : 0,
      margin: rows.length > 1 && u.v ? (rows[0].votes - rows[1].votes) / u.v : 1,
      tie: rows.length > 1 && rows[0].votes === rows[1].votes,
    };
  }
  cache.set(key, out);
  return out;
}
function fill(code) {
  const u = unit(code);
  if (!u) return NODATA;
  if (st.metric === 'turnout') return turnoutScale(u.turnout);
  if (u.tie) return '#d9d0b8';
  // 顏色深淺 = 領先幅度（領先 30 個百分點以上為最深）
  const t = 0.3 + 0.7 * Math.min(u.margin / 0.3, 1);
  return d3.interpolateRgb('#ffffff', partyColor(u.rows[0].party))(t);
}
function label(f, level = st.level) {
  const p = f.properties;
  if (level === 'county') return p.COUNTYNAME;
  if (level === 'town') return p.COUNTYNAME + p.TOWNNAME;
  return p.COUNTYNAME + p.TOWNNAME + (p.VILLNAME || '（未編定村里）');
}
const scope = feats => st.view ? feats.filter(f => f.properties.COUNTYCODE === st.view) : feats;

/* ---------- 狀態 ---------- */
function allowed() {
  const a = LEVELS[st.election];
  return st.view ? a.filter(l => l !== 'county') : a;
}
function update() {
  const a = allowed();
  if (!a.includes(st.level)) st.level = a[0];
  st.hover = null;
  for (const [id, key] of [['seg-election', 'election'], ['seg-level', 'level'], ['seg-metric', 'metric']])
    d3.selectAll(`#${id} button`).classed('on', function () { return this.dataset.v === st[key]; });
  d3.selectAll('#seg-level button').property('disabled', function () { return !a.includes(this.dataset.v); });
  draw(); renderCrumb(); renderLegend(); renderSummary(); renderDetail();
}
function bind() {
  for (const [id, key] of [['seg-election', 'election'], ['seg-level', 'level'], ['seg-metric', 'metric']])
    d3.selectAll(`#${id} button`).on('click', function () { st[key] = this.dataset.v; st.sel = null; update(); });
}

/* ---------- 地圖 ---------- */
function bbox(feats) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = c => {
    if (typeof c[0] === 'number') {
      if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1];
      if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1];
    } else c.forEach(walk);
  };
  feats.forEach(f => f.geometry && walk(f.geometry.coordinates));
  return b;
}
const fit = (b, x0, y0, x1, y1) => d3.geoMercator()
  .fitExtent([[x0, y0], [x1, y1]], { type: 'MultiPoint', coordinates: [[b[0], b[1]], [b[2], b[3]]] });

function draw() {
  const node = svg.node(), W = node.clientWidth, H = node.clientHeight;
  if (!W || !H) return;
  svg.attr('viewBox', `0 0 ${W} ${H}`);
  svg.call(zoom.transform, d3.zoomIdentity);
  root.selectAll('*').remove();
  const feats = scope(F[st.level]);
  if (st.view) {
    const cf = F.county.filter(f => f.properties.COUNTYCODE === st.view);
    layer(root, feats, fit(FITBOX[st.view] || bbox(cf), 24, 40, W - 24, H - 24), true);
    return;
  }
  const off = f => f.properties.COUNTYCODE === KINMEN || f.properties.COUNTYCODE === MATSU;
  layer(root, feats.filter(f => !off(f)), fit([119.25, 21.85, 122.05, 25.35], 20, 20, W - 20, H - 20), false);
  // 離島附圖
  const iw = Math.min(150, W * 0.28), ih1 = iw * 1.05, ih2 = iw * 0.62;
  inset(MATSU, '連江縣', [119.88, 25.92, 120.53, 26.4], 10, 10, iw, ih1);
  inset(KINMEN, '金門縣', FITBOX[KINMEN], 10, 20 + ih1, iw, ih2);
}
function inset(code, name, box, x, y, w, h) {
  const g = root.append('g');
  const id = 'clip' + code;
  g.append('clipPath').attr('id', id).append('rect').attr('x', x).attr('y', y).attr('width', w).attr('height', h);
  g.append('rect').attr('class', 'inset-frame').attr('x', x).attr('y', y).attr('width', w).attr('height', h);
  const inner = g.append('g').attr('clip-path', `url(#${id})`);
  layer(inner, F[st.level].filter(f => f.properties.COUNTYCODE === code), fit(box, x + 6, y + 16, x + w - 6, y + h - 6), false, code);
  g.append('text').attr('class', 'inset-label').attr('x', x + 5).attr('y', y + 13).text(name);
}
function layer(g, feats, proj, inView, only) {
  const path = d3.geoPath(proj), key = CODE[st.level];
  g.append('g').selectAll('path').data(feats).join('path')
    .attr('class', 'unit').attr('d', path)
    .attr('fill', f => fill(f.properties[key]))
    .on('mouseenter', function (e, f) { st.hover = f; hl.attr('d', this.getAttribute('d')); renderDetail(); })
    .on('mousemove', (e, f) => tip(e, f))
    .on('mouseleave', () => { st.hover = null; hl.attr('d', null); d3.select('#tip').attr('hidden', true); renderDetail(); })
    .on('click', (e, f) => {
      if (!st.view) { st.view = f.properties.COUNTYCODE; st.sel = null; update(); return; }
      st.sel = st.sel === f.properties[key] ? null : f.properties[key];
      st.selFeature = st.sel ? f : null;
      root.selectAll('.pin').attr('d', st.sel ? path(f) : null);
      renderDetail();
    });
  const inC = f => only ? f.properties.COUNTYCODE === only : (inView ? f.properties.COUNTYCODE === st.view : true);
  const skip = f => !only && !inView && (f.properties.COUNTYCODE === KINMEN || f.properties.COUNTYCODE === MATSU);
  if (st.level === 'village' && inView)
    g.append('g').selectAll('path').data(F.town.filter(inC)).join('path').attr('class', 'b-town').attr('d', path);
  if (st.level !== 'county' || inView)
    g.append('g').selectAll('path').data(F.county.filter(f => inC(f) && !skip(f))).join('path').attr('class', 'b-county').attr('d', path);
  // 滑過與選取的外框另外畫在最上層（不搬動原本的圖徵，避免點擊失效）
  const hl = g.append('path').attr('class', 'hl');
  const pinned = st.sel && feats.find(f => f.properties[key] === st.sel);
  g.append('path').attr('class', 'hl pin').attr('d', pinned ? path(pinned) : null);
  // 文字標籤：全國看縣市名，縣內看鄉鎮市區名
  if (only) return;
  const lab = inView ? F.town.filter(inC) : (st.level === 'county' ? feats : []);
  g.append('g').selectAll('text').data(lab).join('text').attr('class', 'mlabel')
    .attr('transform', f => { const c = path.centroid(f); return `translate(${c[0]},${c[1]})`; })
    .attr('dy', '.35em').text(f => inView ? f.properties.TOWNNAME : f.properties.COUNTYNAME);
}
function tip(e, f) {
  const u = unit(f.properties[CODE[st.level]]);
  let s = label(f);
  if (u) s += st.metric === 'turnout' ? `｜投票率 ${pct(u.turnout)}`
    : `｜${u.rows[0].name}（${partyName(u.rows[0].party)}）${pct(u.rows[0].share)}`;
  const box = document.getElementById('mapwrap').getBoundingClientRect();
  const t = d3.select('#tip').attr('hidden', null).text(s);
  const w = t.node().offsetWidth;
  let x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
  if (x + w > box.width - 4) x = e.clientX - box.left - w - 10;
  t.style('left', x + 'px').style('top', y + 'px');
}

/* ---------- 側欄 ---------- */
function candHTML(u) {
  return u.rows.map(r => `<div class="cand"><div class="top">
      <span class="nm">${r.name}<span class="pt">${partyName(r.party)}</span></span>
      <span class="num">${fmt(r.votes)}　${pct(r.share)}</span></div>
      <div class="bar"><i style="width:${r.share}%;background:${partyColor(r.party)}"></i></div></div>`).join('');
}
function metaHTML(u) {
  return `<div class="meta">選舉人 ${fmt(u.electors)}｜投票數 ${fmt(u.ballots)}｜投票率 ${pct(u.turnout)}</div>`;
}
function renderCrumb() {
  const c = d3.select('#crumb').html('');
  if (!st.view) { c.text('全國（點選縣市進入）'); return; }
  c.append('a').text('全國').on('click', () => { st.view = null; st.sel = null; update(); });
  c.append('span').text(' › ' + F.county.find(f => f.properties.COUNTYCODE === st.view).properties.COUNTYNAME);
}
function renderLegend() {
  const el = d3.select('#legend').html('');
  if (st.metric === 'turnout') {
    el.append('div').text('投票率');
    el.append('div').attr('class', 'grad').style('background', 'linear-gradient(90deg,#f3eef8,#4a1486)');
    el.append('div').attr('class', 'ticks').html('<span>45%</span><span>65%</span><span>85%</span>');
  } else {
    const seen = new Map();
    for (const f of scope(F[st.level])) {
      const u = unit(f.properties[CODE[st.level]]);
      if (u && !u.tie) seen.set(u.rows[0].party, (seen.get(u.rows[0].party) || 0) + 1);
    }
    const rows = [...seen].sort((a, b) => b[1] - a[1]);
    const main = rows.filter(r => PARTY[r[0]]), other = rows.filter(r => !PARTY[r[0]]);
    for (const [p] of main)
      el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${partyColor(p)}"></span>${partyName(p)}`);
    if (other.length) el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${OTHER}"></span>其他政黨`);
    el.append('div').attr('class', 'note').text('顏色越深表示領先幅度越大');
  }
  el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${NODATA}"></span>無資料／未舉行`);
}
function renderSummary() {
  const el = d3.select('#summary').html('');
  const cname = st.view && F.county.find(f => f.properties.COUNTYCODE === st.view).properties.COUNTYNAME;
  el.append('h2').text(`${cname || '全國'}｜${ELECTION[st.election]}選舉`);
  if (st.election === 'mayor' && st.view) {
    const u = unit(st.view, 'mayor', 'county');
    el.append('div').html(metaHTML(u) + candHTML(u));
  }
  const counts = new Map(); let n = 0, ties = 0;
  for (const f of scope(F[st.level])) {
    const u = unit(f.properties[CODE[st.level]]);
    if (!u) continue; n++;
    if (u.tie) { ties++; continue; }
    counts.set(u.rows[0].party, (counts.get(u.rows[0].party) || 0) + 1);
  }
  el.append('h3').text(`各${LEVEL[st.level]}最高票政黨（共 ${fmt(n)} 個${LEVEL[st.level]}有資料）`);
  if (!n) { el.append('div').attr('class', 'hint').text(st.election === 'township' ? '此縣市沒有鄉鎮市區長選舉。' : '沒有資料。'); return; }
  for (const [p, c] of [...counts].sort((a, b) => b[1] - a[1]))
    el.append('div').attr('class', 'count').html(`<span class="sw" style="background:${partyColor(p)}"></span>${partyName(p)}<span class="n">${fmt(c)}</span>`);
  if (ties) el.append('div').attr('class', 'count').html(`<span class="sw" style="background:#d9d0b8"></span>最高票同票<span class="n">${ties}</span>`);
}
function renderDetail() {
  const el = d3.select('#detail').html('');
  const f = st.hover || (st.sel && st.selFeature);
  el.append('h3').text(LEVEL[st.level] + '結果');
  if (!f) {
    el.append('div').attr('class', 'hint').text(st.view ? '滑過地圖查看各單位結果，點一下可固定；滾輪可縮放、拖曳可平移。' : '滑過地圖查看結果，點選縣市進入該縣市。');
    return;
  }
  const u = unit(f.properties[CODE[st.level]]);
  el.append('h2').text(label(f));
  if (!u) {
    const why = st.level === 'village' && !f.properties.VILLNAME ? '未編定村里，沒有對應的投開票資料。'
      : st.election === 'township' ? '此處沒有鄉鎮市區長選舉（直轄市的區與省轄市的區不選區長，原住民區除外）。'
        : '原始檔中沒有這個單位的資料。';
    el.append('div').attr('class', 'hint').text(why);
    return;
  }
  let flags = '';
  if (u.rows.length === 1) flags += '<div class="flag">同額競選（只有一位候選人）</div>';
  if (u.tie) flags += '<div class="flag">最高票同票，當選人依法抽籤決定，本資料無法判斷</div>';
  if (u.multi) flags += '<div class="flag">此村與鄰近村共用投開票所，數字為合併結果</div>';
  el.append('div').html(metaHTML(u) + flags + candHTML(u));
}
