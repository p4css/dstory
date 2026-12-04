/* 選舉地圖：左圖觀察變項 × 右圖選舉結果，縣市／鄉鎮市區／村里三層 */
const PARTY = {
  '中國國民黨': '#1f5fae', '民主進步黨': '#1a9641', '台灣民眾黨': '#27b5b8',
  '時代力量': '#e6b400', '台灣基進': '#a6432a', '無': '#7f7f7f',
};
const OTHER = '#8e5ea2', NODATA = '#e4e4de', YES = '#d95f02', NO = '#5e3c99', TIE = '#d9d0b8';
const SHORT = { '中國國民黨': '國民黨', '民主進步黨': '民進黨', '台灣民眾黨': '民眾黨', '無': '無黨籍' };
const ELECTION = {
  mayor: '2026 縣市長', council: '2026 縣市議員', referendum: '2026 公投第22案',
  president2024: '2024 總統', mayor2022: '2022 縣市長',
};
// cand：比候選人；party：同黨候選人加總；ref：同意／不同意
const TYPE = { mayor: 'cand', council: 'party', referendum: 'ref', president2024: 'cand', mayor2022: 'cand' };
const BG = ['mayor2022', 'president2024', 'mayor', 'council'];   // 跨選舉藍綠比較的順序
const KMT = '中國國民黨', DPP = '民主進步黨';
const LEVEL = { county: '縣市', town: '鄉鎮市區', village: '村里' };
const CODE = { county: 'COUNTYCODE', town: 'TOWNCODE', village: 'VILLCODE' };
const KINMEN = '09020', MATSU = '09007';
// 金門縣含烏坵（距金門本島約 130 公里），縣內檢視時只對焦金門本島
const FITBOX = { [KINMEN]: [118.13, 24.36, 118.52, 24.56] };
const SEQ = ['#f3eef8', '#4a1486'];
const yesScale = d3.scaleLinear().domain([30, 50, 70]).range([NO, '#f7f7f7', YES]).clamp(true);
const bgScale = d3.scaleLinear().domain([-30, 0, 30]).range([PARTY[KMT], '#f7f7f7', PARTY[DPP]]).clamp(true);
const signed = v => (v > 0 ? '+' : '') + v.toFixed(1);
const fmt = d3.format(','), pct = v => v.toFixed(2) + '%';
const partyName = p => SHORT[p] || p;

const st = { election: 'mayor', level: 'county', metric: 'result', lvar: 'old', view: null, hover: null, sel: null, selFeature: null, pinD: null };
let topo, R, D, F = {}, cache = new Map(), lscale = null;

/* 左圖的觀察變項。demo 欄位：0 人口 1 戶數 2 0–14 歲 3 20–39 歲 4 65 歲以上 5 20 歲以上 6 15 歲以上 7 大專以上 8 國小以下 */
const demo = code => D[st.level][code];
const ratio = (i, j, k = 100) => code => { const d = demo(code); return d && d[i] != null && d[j] ? d[i] / d[j] * k : null; };
const bgValue = u => !u || (u.kmt == null && u.dpp == null) ? null : (u.dpp || 0) - (u.kmt || 0);
const VARS = {
  turnout: { label: '投票率（右圖的選舉）', unit: '%', get: code => { const u = unit(code); return u ? u.turnout : null; } },
  old: { label: '65 歲以上人口比例', unit: '%', get: ratio(4, 0) },
  old2022: { label: '65 歲以上人口比例（2022 年 10 月）', unit: '%', get: ratio(14, 13) },
  oldChange: {
    label: '65 歲以上比例的變化（2022→2026）', unit: '百分點',
    get: code => { const a = ratio(4, 0)(code), b = ratio(14, 13)(code); return a == null || b == null ? null : a - b; },
  },
  young: { label: '20–39 歲人口比例', unit: '%', get: ratio(3, 0) },
  child: { label: '0–14 歲人口比例', unit: '%', get: ratio(2, 0) },
  college: { label: '大專以上比例（15 歲以上）', unit: '%', get: ratio(7, 6) },
  primary: { label: '國小以下比例（15 歲以上）', unit: '%', get: ratio(8, 6) },
  hh: { label: '平均每戶人口', unit: '人', get: ratio(0, 1, 1) },
  density: { label: '人口密度（人／平方公里）', unit: '人/km²', log: true, get: ratio(0, 9, 1) },
  incMedian: { label: '綜合所得中位數（千元，2023）', unit: '千元', get: code => { const d = demo(code); return d && d[12] != null ? d[12] : null; } },
  incMean: { label: '綜合所得平均數（千元，2023）', unit: '千元', get: ratio(11, 10, 1) },
};
// 數值的顯示格式：比例一位小數，每戶人口兩位，密度與所得取整數加千分位
const numText = (V, v) => V.unit === '%' ? v.toFixed(1) + '%' : V.unit === '百分點' ? signed(v) : V.unit === '人' ? v.toFixed(2) : d3.format(',')(Math.round(v));
// 民進黨的兩黨相對得票率 = 民進黨／（民進黨＋國民黨）；任一黨未提名則不計
const twoParty = u => u && u.kmt != null && u.dpp != null && u.kmt + u.dpp > 0 ? u.dpp / (u.kmt + u.dpp) * 100 : null;
// 2026 縣市長相較 2022 縣市長的變化（百分點）。2022 有些縣市是三強，所以用兩黨相對得票率比較
const swing = code => {
  const a = twoParty(unit(code, 'mayor', st.level)), b = twoParty(unit(code, 'mayor2022', st.level));
  return a == null || b == null ? null : a - b;
};
const swingScale = d3.scaleLinear().domain([-15, 0, 15]).range([PARTY[KMT], '#f7f7f7', PARTY[DPP]]).clamp(true);
for (const e of BG) VARS['bg_' + e] = {
  label: `${ELECTION[e]} 藍綠差距`, unit: '百分點', diverging: true,
  get: code => bgValue(unit(code, e, st.level)),
};
// 右圖用來算相關的數值：公投看同意率，其餘看藍綠差距
const rightValue = code => {
  if (st.metric === 'swing') return swing(code);
  const u = unit(code); return !u ? null : TYPE[st.election] === 'ref' ? u.yes : bgValue(u);
};
const rightLabel = () => st.metric === 'swing' ? '民進黨兩黨相對得票率的變化，2022→2026（百分點）'
  : TYPE[st.election] === 'ref' ? '同意率（%）' : '藍綠差距（綠−藍，百分點）';

const maps = ['L', 'R'].map(side => {
  const svg = d3.select('#map' + side);
  return { side, svg, root: svg.append('g') };
});
const zoom = d3.zoom().scaleExtent([1, 40]).on('zoom', function (e) {
  for (const m of maps) {   // 兩張圖同步縮放平移
    m.root.attr('transform', e.transform);
    if (m.svg.node() !== this) m.svg.property('__zoom', e.transform);
  }
});
// 觸控裝置：單指滑動交給頁面捲動（地圖佔了大半個畫面，否則無法往下捲），縮放改用地圖右上角的按鈕
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
zoom.filter(e => (!e.ctrlKey || e.type === 'wheel') && !e.button && !(TOUCH && e.type.startsWith('touch')));
maps.forEach(m => {
  m.svg.call(zoom).on('dblclick.zoom', null);
  if (TOUCH) m.svg.style('touch-action', 'manipulation');
});
d3.selectAll('.zbtn button').on('click', function () {
  const m = maps.find(x => x.side === this.closest('.mapwrap').id.slice(-1)), t = m.svg.transition().duration(250);
  if (this.dataset.z === 'reset') zoom.transform(t, d3.zoomIdentity);
  else zoom.scaleBy(t, this.dataset.z === 'in' ? 1.6 : 1 / 1.6);
});

const rowColor = r => TYPE[st.election] === 'ref' ? (r.name === '同意' ? YES : NO) : (PARTY[r.party] || OTHER);
const rowKey = r => TYPE[st.election] === 'cand' ? r.party : r.name;

Promise.all([d3.json('data/tw.topo.json'), d3.json('data/results.json'), d3.json('data/demo.json')]).then(([t, r, d]) => {
  topo = t; R = r; D = d;
  for (const lv of ['county', 'town', 'village']) F[lv] = topojson.feature(topo, topo.objects[lv]).features;
  d3.selectAll('.loading').remove();
  bind(); update();
  window.addEventListener('resize', () => { draw(); renderScatter(); });
}).catch(e => { d3.selectAll('.loading').text('資料載入失敗：' + e.message); });

/* ---------- 資料 ---------- */
function summarize(election, cands, votes, e, b, v, multi) {
  const share = n => v ? n / v * 100 : 0;
  const all = cands.map((c, i) => ({ no: c[0], name: c[1], party: c[2], district: c[3], votes: votes[i], share: share(votes[i]) }));
  // 某黨在這個單位的得票率；該黨沒有候選人時為 null
  const partyShare = p => { const xs = all.filter(c => c.party === p); return xs.length ? share(d3.sum(xs, c => c.votes)) : null; };
  let rows = all;
  if (TYPE[election] === 'party') {   // 議員：把同黨候選人的票加總，觀察政黨得票比例
    const m = new Map();
    for (const c of all) m.set(c.party, (m.get(c.party) || 0) + c.votes);
    rows = [...m].map(([party, n]) => ({ name: partyName(party), party, votes: n, share: share(n) }));
  }
  rows = rows.slice().sort((a, b) => b.votes - a.votes || (a.no || 0) - (b.no || 0));
  return {
    rows, electors: e, ballots: b, valid: v, multi: !!multi,
    cands: TYPE[election] === 'party' ? all.slice().sort((a, b) => b.votes - a.votes) : null,
    turnout: e ? b / e * 100 : 0,
    margin: rows.length > 1 && v ? (rows[0].votes - rows[1].votes) / v : 1,
    tie: rows.length > 1 && rows[0].votes === rows[1].votes,
    yes: TYPE[election] === 'ref' ? share((all.find(r => r.name === '同意') || {}).votes || 0) : null,
    kmt: partyShare(KMT), dpp: partyShare(DPP),
  };
}
function unit(code, election = st.election, level = st.level) {
  const key = election + level + code;
  if (cache.has(key)) return cache.get(key);
  const u = R[election][level] && R[election][level][code];
  const out = u ? summarize(election, R[election].cands[u.c], u.s, u.e, u.b, u.v, u.m) : null;
  cache.set(key, out);
  return out;
}
// 全國合計：議員依政黨、公投依同意／不同意、其餘依候選人加總
function national(election) {
  const key = election + 'national';
  if (cache.has(key)) return cache.get(key);
  const m = new Map(); let e = 0, b = 0, v = 0;
  for (const u of Object.values(R[election].county)) {
    e += u.e; b += u.b; v += u.v;
    R[election].cands[u.c].forEach((c, i) => {
      const k = TYPE[election] === 'party' ? '|' + c[2] : c[1] + '|' + c[2];
      m.set(k, (m.get(k) || 0) + u.s[i]);
    });
  }
  const cands = [...m.keys()].map((k, i) => [i + 1, ...k.split('|')]);
  const out = summarize(election, cands, [...m.values()], e, b, v);
  out.cands = null;
  cache.set(key, out);
  return out;
}
function fillR(code) {
  if (st.metric === 'swing') { const v = swing(code); return v == null ? NODATA : swingScale(v); }
  const u = unit(code);
  if (!u) return NODATA;
  if (TYPE[st.election] === 'ref') return yesScale(u.yes);
  if (st.metric === 'bg') { const v = bgValue(u); return v == null ? NODATA : bgScale(v); }
  if (u.tie) return TIE;
  // 顏色深淺 = 領先幅度（領先 30 個百分點以上為最深）
  const t = 0.3 + 0.7 * Math.min(u.margin / 0.3, 1);
  return d3.interpolateRgb('#ffffff', rowColor(u.rows[0]))(t);
}
function fillL(code) {
  const v = VARS[st.lvar].get(code);
  return v == null ? NODATA : lscale(v);
}
// 左圖色階：依目前範圍內各單位的第 5–95 百分位調整，讓縣內差異也看得出來
function makeLeftScale() {
  const V = VARS[st.lvar];
  if (V.diverging) { lscale = bgScale; return; }
  const vals = scope(F[st.level]).map(f => V.get(f.properties[CODE[st.level]])).filter(v => v != null).sort(d3.ascending);
  let lo = d3.quantileSorted(vals, 0.05) ?? 0, hi = d3.quantileSorted(vals, 0.95) ?? 1;
  if (hi - lo < 1e-9) { lo = vals[0] ?? 0; hi = (vals[vals.length - 1] ?? 1) + 1e-9; }
  // 人口密度差距達數千倍，用對數色階
  lscale = (V.log ? d3.scaleLog().domain([Math.max(lo, 1), Math.max(hi, 2)]) : d3.scaleLinear().domain([lo, hi])).range(SEQ).clamp(true);
  lscale.lo = lo; lscale.hi = hi;
}
function label(f, level = st.level) {
  const p = f.properties;
  if (level === 'county') return p.COUNTYNAME;
  if (level === 'town') return p.COUNTYNAME + p.TOWNNAME;
  return p.COUNTYNAME + p.TOWNNAME + (p.VILLNAME || '（未編定村里）');
}
const scope = feats => st.view ? feats.filter(f => f.properties.COUNTYCODE === st.view) : feats;
const countyName = () => F.county.find(f => f.properties.COUNTYCODE === st.view).properties.COUNTYNAME;
const varText = v => v == null ? '無資料' : VARS[st.lvar].diverging ? `${v > 0 ? '綠' : '藍'} +${Math.abs(v).toFixed(1)} 百分點`
  : numText(VARS[st.lvar], v) + (VARS[st.lvar].unit === '%' ? '' : ' ' + VARS[st.lvar].unit);

/* ---------- 狀態 ---------- */
const allowed = () => st.view ? ['town', 'village'] : ['county', 'town', 'village'];
function update() {
  const a = allowed();
  if (!a.includes(st.level)) st.level = a[0];
  if (TYPE[st.election] === 'ref') st.metric = 'result';
  if (st.metric === 'swing' && st.election !== 'mayor') st.metric = 'bg';   // 變化量只有 2026 縣市長對 2022 縣市長
  st.hover = null;
  for (const [id, key] of [['seg-level', 'level'], ['seg-metric', 'metric']])
    d3.selectAll(`#${id} button`).classed('on', function () { return this.dataset.v === st[key]; });
  d3.selectAll('#seg-level button').property('disabled', function () { return !a.includes(this.dataset.v); });
  d3.select('#seg-metric button[data-v=result]').text({ cand: '最高票政黨', party: '政黨得票', ref: '同意率' }[TYPE[st.election]]);
  d3.select('#seg-metric button[data-v=bg]').property('disabled', TYPE[st.election] === 'ref');
  d3.select('#seg-metric button[data-v=swing]').property('disabled', st.election !== 'mayor');
  d3.select('#sel-election').property('value', st.election);
  d3.select('#sel-var').property('value', st.lvar);
  makeLeftScale();
  draw(); renderCrumb(); renderLegendL(); renderLegendR(); renderSummary(); renderScatter(); renderDetail();
}
function bind() {
  d3.select('#sel-election').selectAll('option').data(Object.keys(ELECTION)).join('option').attr('value', d => d).text(d => ELECTION[d]);
  const groups = [['觀察變項', Object.keys(VARS).filter(k => !k.startsWith('bg_'))], ['其他選舉的藍綠差距', Object.keys(VARS).filter(k => k.startsWith('bg_'))]];
  d3.select('#sel-var').selectAll('optgroup').data(groups).join('optgroup').attr('label', d => d[0])
    .selectAll('option').data(d => d[1]).join('option').attr('value', d => d).text(d => VARS[d].label);
  d3.select('#sel-election').on('change', function () { st.election = this.value; update(); });
  d3.select('#sel-var').on('change', function () { st.lvar = this.value; update(); });
  for (const [id, key] of [['seg-level', 'level'], ['seg-metric', 'metric']])
    d3.selectAll(`#${id} button`).on('click', function () {
      st[key] = this.dataset.v;
      if (key === 'level') { st.sel = null; st.selFeature = null; st.pinD = null; }
      update();
    });
}

/* ---------- 地圖 ---------- */
function bbox(feats) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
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
  for (const m of maps) {
    const node = m.svg.node(), W = node.clientWidth, H = node.clientHeight;
    if (!W || !H) continue;
    m.svg.attr('viewBox', `0 0 ${W} ${H}`).property('__zoom', d3.zoomIdentity);
    m.root.attr('transform', null).selectAll('*').remove();
    const feats = scope(F[st.level]);
    if (st.view) {
      const cf = F.county.filter(f => f.properties.COUNTYCODE === st.view);
      layer(m, m.root, feats, fit(FITBOX[st.view] || bbox(cf), 20, 20, W - 20, H - 20), true);
    } else {
      const off = f => f.properties.COUNTYCODE === KINMEN || f.properties.COUNTYCODE === MATSU;
      layer(m, m.root, feats.filter(f => !off(f)), fit([119.25, 21.85, 122.05, 25.35], 16, 16, W - 16, H - 16), false);
      // 離島附圖
      const iw = Math.min(120, W * 0.26), ih1 = iw * 1.05, ih2 = iw * 0.62;
      inset(m, MATSU, '連江縣', [119.88, 25.92, 120.53, 26.4], 8, 8, iw, ih1);
      inset(m, KINMEN, '金門縣', FITBOX[KINMEN], 8, 16 + ih1, iw, ih2);
    }
    // 滑過與選取的外框畫在最上層；兩張圖大小相同，所以同一個路徑可以直接共用
    m.root.append('path').attr('class', 'hl hover');
    m.root.append('path').attr('class', 'hl pin').attr('d', st.pinD);
  }
}
function inset(m, code, name, box, x, y, w, h) {
  const g = m.root.append('g'), id = 'clip' + m.side + code;
  g.append('clipPath').attr('id', id).append('rect').attr('x', x).attr('y', y).attr('width', w).attr('height', h);
  g.append('rect').attr('class', 'inset-frame').attr('x', x).attr('y', y).attr('width', w).attr('height', h);
  const inner = g.append('g').attr('clip-path', `url(#${id})`);
  layer(m, inner, F[st.level].filter(f => f.properties.COUNTYCODE === code), fit(box, x + 6, y + 16, x + w - 6, y + h - 6), false, code);
  g.append('text').attr('class', 'inset-label').attr('x', x + 5).attr('y', y + 13).text(name);
}
function layer(m, g, feats, proj, inView, only) {
  const path = d3.geoPath(proj), key = CODE[st.level], fill = m.side === 'L' ? fillL : fillR;
  g.append('g').selectAll('path').data(feats).join('path')
    .attr('class', 'unit').attr('d', path)
    .attr('fill', f => fill(f.properties[key]))
    .on('mouseenter', function (e, f) { st.hover = f; d3.selectAll('.hl.hover').attr('d', this.getAttribute('d')); renderDetail(); markScatter(); })
    .on('mousemove', (e, f) => tip(e, f, m))
    .on('mouseleave', () => { st.hover = null; d3.selectAll('.hl.hover').attr('d', null); d3.selectAll('.tip').attr('hidden', true); renderDetail(); markScatter(); })
    .on('click', function (e, f) {
      if (!st.view) { st.view = f.properties.COUNTYCODE; st.sel = null; st.selFeature = null; st.pinD = null; update(); return; }
      st.sel = st.sel === f.properties[key] ? null : f.properties[key];
      st.selFeature = st.sel ? f : null;
      st.pinD = st.sel ? this.getAttribute('d') : null;
      d3.selectAll('.hl.pin').attr('d', st.pinD);
      renderDetail(); markScatter();
    });
  const inC = f => only ? f.properties.COUNTYCODE === only : (inView ? f.properties.COUNTYCODE === st.view : true);
  const skip = f => !only && !inView && (f.properties.COUNTYCODE === KINMEN || f.properties.COUNTYCODE === MATSU);
  if (st.level === 'village' && inView)
    g.append('g').selectAll('path').data(F.town.filter(inC)).join('path').attr('class', 'b-town').attr('d', path);
  if (st.level !== 'county' || inView)
    g.append('g').selectAll('path').data(F.county.filter(f => inC(f) && !skip(f))).join('path').attr('class', 'b-county').attr('d', path);
  // 文字標籤：全國看縣市名，縣內的鄉鎮市區層看鄉鎮市區名
  if (only) return;
  const lab = inView ? (st.level === 'town' ? F.town.filter(inC) : []) : (st.level === 'county' ? feats : []);
  g.append('g').selectAll('text').data(lab.filter(f => path.centroid(f).every(Number.isFinite))).join('text').attr('class', 'mlabel')
    .attr('transform', f => { const c = path.centroid(f); return `translate(${c[0]},${c[1]})`; })
    .attr('dy', '.35em').text(f => inView ? f.properties.TOWNNAME : f.properties.COUNTYNAME);
}
function tip(e, f, m) {
  const code = f.properties[CODE[st.level]], u = unit(code);
  let s = label(f);
  if (m.side === 'L') s += `｜${varText(VARS[st.lvar].get(code))}`;
  else if (st.metric === 'swing') { const v = swing(code); s += v == null ? '｜無法比較' : `｜綠營 ${signed(v)} 百分點`; }
  else if (u) {
    const r = u.rows[0];
    s += TYPE[st.election] === 'ref' ? `｜同意 ${pct(u.yes)}`
      : st.metric === 'bg' ? `｜綠−藍 ${signed(bgValue(u) || 0)} 百分點`
        : TYPE[st.election] === 'party' ? `｜${r.name} ${pct(r.share)}`
          : `｜${r.name}（${partyName(r.party)}）${pct(r.share)}`;
  }
  const wrap = document.getElementById('wrap' + m.side), box = wrap.getBoundingClientRect();
  const t = d3.select(wrap).select('.tip').attr('hidden', null).text(s);
  const w = t.node().offsetWidth;
  let x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
  if (x + w > box.width - 4) x = Math.max(2, e.clientX - box.left - w - 10);
  t.style('left', x + 'px').style('top', y + 'px');
}

/* ---------- 圖例 ---------- */
function gradLegend(el, title, css, ticks, note) {
  el.append('div').text(title);
  el.append('div').attr('class', 'grad').style('background', css);
  el.append('div').attr('class', 'ticks').html(ticks.map(t => `<span>${t}</span>`).join(''));
  if (note) el.append('div').attr('class', 'note').text(note);
}
const noDataRow = el => el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${NODATA}"></span>無資料`);
function renderLegendL() {
  const el = d3.select('#legendL').html(''), V = VARS[st.lvar];
  if (V.diverging) gradLegend(el, V.label + '（百分點）', `linear-gradient(90deg,${PARTY[KMT]},#f7f7f7,${PARTY[DPP]})`, ['藍 +30', '0', '綠 +30']);
  else {
    const f = v => numText(V, v), mid = V.log ? Math.sqrt(Math.max(lscale.lo, 1) * Math.max(lscale.hi, 2)) : (lscale.lo + lscale.hi) / 2;
    const empty = !scope(F[st.level]).some(x => V.get(x.properties[CODE[st.level]]) != null);
    if (empty) { el.append('div').text(V.label); el.append('div').attr('class', 'note').text('縣市層沒有中位數，請改看平均數或切到鄉鎮市區'); }
    else gradLegend(el, V.label, `linear-gradient(90deg,${SEQ[0]},${SEQ[1]})`, ['≤ ' + f(lscale.lo), f(mid), '≥ ' + f(lscale.hi)],
      '色階依目前範圍的第 5–95 百分位' + (V.log ? '（對數）' : ''));
  }
  noDataRow(el);
}
function tally() {
  const counts = new Map(); let n = 0, ties = 0;
  for (const f of scope(F[st.level])) {
    const u = unit(f.properties[CODE[st.level]]);
    if (!u) continue; n++;
    if (u.tie) { ties++; continue; }
    const k = rowKey(u.rows[0]);
    if (!counts.has(k)) counts.set(k, { n: 0, color: rowColor(u.rows[0]), label: TYPE[st.election] === 'cand' ? partyName(k) : k });
    counts.get(k).n++;
  }
  return { rows: [...counts.values()].sort((a, b) => b.n - a.n), n, ties };
}
function renderLegendR() {
  const el = d3.select('#legendR').html('');
  if (st.metric === 'swing') gradLegend(el, '民進黨兩黨相對得票率的變化，2022→2026 縣市長（百分點）',
    `linear-gradient(90deg,${PARTY[KMT]},#f7f7f7,${PARTY[DPP]})`, ['−15', '0', '+15'], '兩黨相對得票率＝民進黨／（民進黨＋國民黨）；任一黨未提名的縣市不計');
  else if (TYPE[st.election] === 'ref') gradLegend(el, '同意票占有效票比例', `linear-gradient(90deg,${NO},#f7f7f7,${YES})`, ['30%', '50%', '70%']);
  else if (st.metric === 'bg') gradLegend(el, '民進黨得票率 − 國民黨得票率（百分點）', `linear-gradient(90deg,${PARTY[KMT]},#f7f7f7,${PARTY[DPP]})`,
    ['藍 +30', '0', '綠 +30'], '某黨在該選舉未提名時以 0 計');
  else {
    const t = tally(), main = t.rows.filter(r => r.color !== OTHER);
    for (const r of main) el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${r.color}"></span>${r.label}<span class="n">${fmt(r.n)}</span>`);
    const others = d3.sum(t.rows.filter(r => r.color === OTHER), r => r.n);
    if (others) el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${OTHER}"></span>其他政黨<span class="n">${fmt(others)}</span>`);
    if (t.ties) el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${TIE}"></span>同票<span class="n">${t.ties}</span>`);
    el.append('div').attr('class', 'note').text((TYPE[st.election] === 'party'
      ? '依各黨議員候選人得票加總最高者上色；' : '') + `數字為領先的${LEVEL[st.level]}數；越深表示領先越多`);
  }
  noDataRow(el);
}

/* ---------- 側欄 ---------- */
function barsHTML(u) {
  let rows = u.rows;
  if (rows.length > 7) {   // 小黨合併成一列，避免清單過長
    const rest = rows.slice(6), n = d3.sum(rest, r => r.votes);
    rows = rows.slice(0, 6).concat({ name: `其他 ${rest.length} 個政黨`, party: '其他', votes: n, share: u.valid ? n / u.valid * 100 : 0 });
  }
  return rows.map(r => `<div class="cand"><div class="top">
      <span class="nm">${r.name}${TYPE[st.election] === 'cand' ? `<span class="pt">${partyName(r.party)}</span>` : ''}</span>
      <span class="num">${fmt(r.votes)}　${pct(r.share)}</span></div>
      <div class="bar"><i style="width:${r.share}%;background:${rowColor(r)}"></i></div></div>`).join('');
}
function metaHTML(u) {
  let s = `<div class="meta">${TYPE[st.election] === 'ref' ? '投票權人' : '選舉人'} ${fmt(u.electors)}｜投票數 ${fmt(u.ballots)}｜投票率 ${pct(u.turnout)}`;
  if (TYPE[st.election] === 'ref' && u.electors)
    s += `<br>同意票占投票權人 ${pct(u.rows.find(r => r.name === '同意').votes / u.electors * 100)}（通過門檻：同意多於不同意且達 25%）`;
  return s + '</div>';
}
function candListHTML(u, limit) {
  if (!u.cands) return '';
  const rows = u.cands.slice(0, limit);
  return `<h3>候選人得票（前 ${rows.length} 名，共 ${u.cands.length} 人）</h3><table class="cl">` + rows.map(c =>
    `<tr><td><span class="sw" style="background:${PARTY[c.party] || OTHER}"></span></td><td>${c.name}</td>
     <td class="dim">${partyName(c.party)}</td><td class="dim">${c.district.replace('選舉區', '選區')}</td>
     <td class="num">${fmt(c.votes)}</td></tr>`).join('') + '</table>';
}
// 同一個地區在四場選舉的藍綠得票率
function compareHTML(get, who) {
  const cell = v => v == null ? '<td class="num dim">—</td>' : `<td class="num">${v.toFixed(1)}</td>`;
  const rows = BG.map(e => {
    const u = get(e);
    if (!u) return `<tr><td>${ELECTION[e]}</td><td class="dim" colspan="3">無資料</td></tr>`;
    const d = bgValue(u);
    const diff = d == null ? '<td class="num dim">—</td>'
      : `<td class="num" style="color:${d > 0 ? PARTY[DPP] : PARTY[KMT]}">${d > 0 ? '綠' : '藍'} +${Math.abs(d).toFixed(1)}</td>`;
    return `<tr${e === st.election ? ' class="cur"' : ''}><td>${ELECTION[e]}</td>${cell(u.kmt)}${cell(u.dpp)}${diff}</tr>`;
  }).join('');
  return `<h3>${who}的藍綠得票率（%）</h3><table class="cl cmp"><tr><th></th><th>國民黨</th><th>民進黨</th><th>差距</th></tr>${rows}</table>`;
}
function demoHTML(code) {
  const d = demo(code);
  if (!d) return '';
  const p = (i, j) => d[i] != null && d[j] ? (d[i] / d[j] * 100).toFixed(1) + '%' : '—';
  const n = v => v == null ? '—' : fmt(Math.round(v));
  return `<h3>人口概況</h3><table class="cl"><tr><td>人口</td><td class="num">${fmt(d[0])}</td><td>65 歲以上</td><td class="num">${p(4, 0)}</td></tr>
    <tr><td>20–39 歲</td><td class="num">${p(3, 0)}</td><td>大專以上</td><td class="num">${p(7, 6)}</td></tr>
    <tr><td>密度（人/km²）</td><td class="num">${n(d[9] ? d[0] / d[9] : null)}</td><td>所得中位數（千元）</td><td class="num">${n(d[12])}</td></tr></table>`;
}
function renderCrumb() {
  const c = d3.select('#crumb').html('');
  if (!st.view) { c.text('全國（點選縣市進入）'); return; }
  c.append('a').text('全國').on('click', () => { st.view = null; st.sel = null; st.selFeature = null; st.pinD = null; update(); });
  c.append('span').text(' › ' + countyName());
}
function renderSummary() {
  const el = d3.select('#summary').html('');
  el.append('h2').text(`${st.view ? countyName() : '全國'}｜${ELECTION[st.election]}`);
  // 2026、2022 縣市長各縣市候選人不同，全國不列合計
  const total = st.view ? unit(st.view, st.election, 'county') : (st.election.startsWith('mayor') ? null : national(st.election));
  if (total) {
    if (TYPE[st.election] === 'party') el.append('div').attr('class', 'hint').text('各政黨議員候選人得票加總');
    el.append('div').html(metaHTML(total) + barsHTML(total));
  }
  el.append('div').html(compareHTML(e => st.view ? unit(st.view, e, 'county') : national(e), st.view ? countyName() : '全國'));
}
function renderDetail() {
  const el = d3.select('#detail').html('');
  const f = st.hover || (st.sel && st.selFeature);
  el.append('h3').text(LEVEL[st.level] + '結果');
  if (!f) {
    el.append('div').attr('class', 'hint').text(st.view ? '滑過任一張地圖查看該單位，點一下可固定；滾輪縮放、拖曳平移，兩張圖會同步。' : '滑過地圖查看結果，點選縣市進入該縣市。');
    return;
  }
  const code = f.properties[CODE[st.level]], u = unit(code);
  el.append('h2').text(label(f));
  el.append('div').attr('class', 'meta').text(`${VARS[st.lvar].label}：${varText(VARS[st.lvar].get(code))}`);
  if (!u) {
    el.append('div').attr('class', 'hint').text(st.level === 'village' && !f.properties.VILLNAME
      ? '未編定村里，沒有對應的投開票資料。' : '這場選舉沒有這個單位的資料（可能是之後才新設或整併的村里）。');
    el.append('div').html(demoHTML(code));
    return;
  }
  let flags = '';
  if (u.multi) flags += '<div class="flag">此村與鄰近村共用投開票所，數字為合併結果</div>';
  el.append('div').html(metaHTML(u) + flags + barsHTML(u) + demoHTML(code) + compareHTML(e => unit(code, e, st.level), '此' + LEVEL[st.level]) + candListHTML(u, 12));
}

/* ---------- 散布圖：左圖變項 × 右圖數值 ---------- */
let sc = null;
function renderScatter() {
  const el = d3.select('#scatter').html('');
  const key = CODE[st.level], V = VARS[st.lvar];
  const pts = [];
  for (const f of scope(F[st.level])) {
    const code = f.properties[key], x = V.get(code), y = rightValue(code);
    if (x != null && y != null) pts.push({ code, x, y, c: fillR(code) });
  }
  el.append('h3').text(`左右兩圖的關係（${fmt(pts.length)} 個${LEVEL[st.level]}）`);
  if (pts.length < 3) { el.append('div').attr('class', 'hint').text('可比較的單位太少。'); sc = null; return; }
  if (V.log) pts.forEach(p => { p.x = Math.max(p.x, 1); });
  const cx = V.log ? pts.map(p => ({ x: Math.log10(p.x), y: p.y })) : pts;
  el.append('div').attr('class', 'meta').html(`相關係數 r = <b>${corr(cx).toFixed(2)}</b>（未加權${V.log ? '；橫軸取對數' : ''}；每一點是一個${LEVEL[st.level]}）`);
  const W = el.node().clientWidth || 300, H = 210, m = { l: 34, r: 8, t: 6, b: 28 }, dpr = window.devicePixelRatio || 1;
  const cv = el.append('canvas').attr('width', W * dpr).attr('height', H * dpr).style('width', W + 'px').style('height', H + 'px').node();
  const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  const x = (V.log ? d3.scaleLog() : d3.scaleLinear()).domain(d3.extent(pts, p => p.x)).nice().range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain(d3.extent(pts, p => p.y)).nice().range([H - m.b, m.t]);
  const line = (x0, y0, x1, y1, color, alpha) => { ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.globalAlpha = 1; };
  ctx.font = '10px sans-serif'; ctx.fillStyle = '#666'; ctx.lineWidth = 1;
  ctx.textAlign = 'center';
  const xt = V.log ? x.ticks().filter(t => Number.isInteger(Math.log10(t))) : x.ticks(5);
  for (const t of xt) { ctx.fillText(d3.format('~s')(t), x(t), H - m.b + 12); line(x(t), H - m.b, x(t), m.t, '#ccc', .5); }
  ctx.textAlign = 'right';
  for (const t of y.ticks(5)) { ctx.fillText(t, m.l - 4, y(t) + 3); line(m.l, y(t), W - m.r, y(t), '#ccc', .5); }
  const mid = TYPE[st.election] === 'ref' && st.metric !== 'swing' ? 50 : 0;   // 藍綠持平／同意過半的基準線
  if (y.domain()[0] < mid && y.domain()[1] > mid) line(m.l, y(mid), W - m.r, y(mid), '#555', 1);
  ctx.textAlign = 'center'; ctx.fillStyle = '#333';
  ctx.fillText(V.label, (m.l + W - m.r) / 2, H - 3);
  const rad = pts.length > 2000 ? 1.3 : pts.length > 300 ? 2 : 3.2;
  for (const p of pts) {
    ctx.globalAlpha = pts.length > 2000 ? .55 : .9;
    ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(x(p.x), y(p.y), rad, 0, 7); ctx.fill();
    if (pts.length <= 300) { ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = .5; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  // 趨勢線：最小平方法直線（橫軸為對數時以對數值配適），只畫在繪圖區內
  const mx = d3.mean(cx, p => p.x), my = d3.mean(cx, p => p.y);
  const sxx = d3.sum(cx, p => (p.x - mx) ** 2), slope = sxx ? d3.sum(cx, p => (p.x - mx) * (p.y - my)) / sxx : 0;
  const yhat = v => my + slope * ((V.log ? Math.log10(v) : v) - mx), [d0, d1] = x.domain();
  ctx.save(); ctx.beginPath(); ctx.rect(m.l, m.t, W - m.l - m.r, H - m.t - m.b); ctx.clip();
  ctx.lineWidth = 3.5; line(x(d0), y(yhat(d0)), x(d1), y(yhat(d1)), '#fff', .9);
  ctx.lineWidth = 1.6; line(x(d0), y(yhat(d0)), x(d1), y(yhat(d1)), '#000', 1);
  ctx.restore(); ctx.lineWidth = 1;
  const per = V.log ? '橫軸每增為 10 倍' : `橫軸每增加 1${V.unit === '%' || V.unit === '百分點' ? ' 個百分點' : ' ' + V.unit}`;
  el.append('div').attr('class', 'hint').text(`趨勢線（最小平方法）：${per}，縱軸 ${slope > 0 ? '+' : ''}${slope.toFixed(Math.abs(slope) < 0.1 ? 3 : 2)}`);
  el.append('div').attr('class', 'hint').text('縱軸：' + rightLabel());
  sc = { ctx, x, y, base: ctx.getImageData(0, 0, W * dpr, H * dpr), byCode: new Map(pts.map(p => [p.code, p])) };
  markScatter();
}
function corr(pts) {
  const mx = d3.mean(pts, p => p.x), my = d3.mean(pts, p => p.y);
  let a = 0, b = 0, c = 0;
  for (const p of pts) { a += (p.x - mx) * (p.y - my); b += (p.x - mx) ** 2; c += (p.y - my) ** 2; }
  return b && c ? a / Math.sqrt(b * c) : 0;
}
// 在散布圖上標出滑過或固定的單位
function markScatter() {
  if (!sc) return;
  sc.ctx.putImageData(sc.base, 0, 0);
  const f = st.hover || (st.sel && st.selFeature);
  const p = f && sc.byCode.get(f.properties[CODE[st.level]]);
  if (!p) return;
  const { ctx, x, y } = sc;
  ctx.fillStyle = p.c; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x(p.x), y(p.y), 5, 0, 7); ctx.fill(); ctx.stroke();
}
