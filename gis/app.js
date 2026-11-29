/* 2026 地方選舉地圖：縣市長、縣市議員、公投 × 縣市／鄉鎮市區／村里 */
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
const bgScale = d3.scaleLinear().domain([-30, 0, 30]).range([PARTY[KMT], '#f7f7f7', PARTY[DPP]]).clamp(true);
const signed = v => (v > 0 ? '+' : '') + v.toFixed(1);
const LEVEL = { county: '縣市', town: '鄉鎮市區', village: '村里' };
const CODE = { county: 'COUNTYCODE', town: 'TOWNCODE', village: 'VILLCODE' };
const KINMEN = '09020', MATSU = '09007';
// 金門縣含烏坵（距金門本島約 130 公里），縣內檢視時只對焦金門本島
const FITBOX = { [KINMEN]: [118.13, 24.36, 118.52, 24.56] };
const turnoutScale = d3.scaleLinear().domain([45, 85]).range(['#f3eef8', '#4a1486']).clamp(true);
const yesScale = d3.scaleLinear().domain([30, 50, 70]).range([NO, '#f7f7f7', YES]).clamp(true);

const st = { election: 'mayor', level: 'county', metric: 'result', view: null, hover: null, sel: null, selFeature: null };
let topo, R, F = {}, cache = new Map();

const svg = d3.select('#map'), root = svg.append('g');
const zoom = d3.zoom().scaleExtent([1, 40]).on('zoom', e => root.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);
const fmt = d3.format(','), pct = v => v.toFixed(2) + '%';
const partyName = p => SHORT[p] || p;
const rowColor = r => TYPE[st.election] === 'ref' ? (r.name === '同意' ? YES : NO) : (PARTY[r.party] || OTHER);
// 分組的名稱：縣市長是候選人，議員是政黨，公投是同意／不同意
const rowKey = r => TYPE[st.election] === 'cand' ? r.party : r.name;

Promise.all([d3.json('data/tw.topo.json'), d3.json('data/results.json')]).then(([t, r]) => {
  topo = t; R = r;
  for (const lv of ['county', 'town', 'village']) F[lv] = topojson.feature(topo, topo.objects[lv]).features;
  d3.select('#loading').remove();
  bind(); update();
  window.addEventListener('resize', () => draw());
}).catch(e => { d3.select('#loading').text('資料載入失敗：' + e.message); });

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
function fill(code) {
  const u = unit(code);
  if (!u) return NODATA;
  if (st.metric === 'turnout') return turnoutScale(u.turnout);
  if (TYPE[st.election] === 'ref') return yesScale(u.yes);
  if (st.metric === 'bg') return u.kmt == null && u.dpp == null ? NODATA : bgScale((u.dpp || 0) - (u.kmt || 0));
  if (u.tie) return TIE;
  // 顏色深淺 = 領先幅度（領先 30 個百分點以上為最深）
  const t = 0.3 + 0.7 * Math.min(u.margin / 0.3, 1);
  return d3.interpolateRgb('#ffffff', rowColor(u.rows[0]))(t);
}
function label(f, level = st.level) {
  const p = f.properties;
  if (level === 'county') return p.COUNTYNAME;
  if (level === 'town') return p.COUNTYNAME + p.TOWNNAME;
  return p.COUNTYNAME + p.TOWNNAME + (p.VILLNAME || '（未編定村里）');
}
const scope = feats => st.view ? feats.filter(f => f.properties.COUNTYCODE === st.view) : feats;
const countyName = () => F.county.find(f => f.properties.COUNTYCODE === st.view).properties.COUNTYNAME;

/* ---------- 狀態 ---------- */
const allowed = () => st.view ? ['town', 'village'] : ['county', 'town', 'village'];
function update() {
  const a = allowed();
  if (!a.includes(st.level)) st.level = a[0];
  if (TYPE[st.election] === 'ref' && st.metric === 'bg') st.metric = 'result';
  st.hover = null;
  for (const [id, key] of [['seg-election', 'election'], ['seg-level', 'level'], ['seg-metric', 'metric']])
    d3.selectAll(`#${id} button`).classed('on', function () { return this.dataset.v === st[key]; });
  d3.selectAll('#seg-level button').property('disabled', function () { return !a.includes(this.dataset.v); });
  d3.select('#seg-metric button[data-v=result]').text(
    { cand: '最高票政黨', party: '政黨得票', ref: '同意率' }[TYPE[st.election]]);
  d3.select('#seg-metric button[data-v=bg]').property('disabled', TYPE[st.election] === 'ref');
  draw(); renderCrumb(); renderLegend(); renderSummary(); renderDetail();
}
function bind() {
  for (const [id, key] of [['seg-election', 'election'], ['seg-level', 'level'], ['seg-metric', 'metric']])
    d3.selectAll(`#${id} button`).on('click', function () {
      st[key] = this.dataset.v;
      if (key === 'level') { st.sel = null; st.selFeature = null; }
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
  const g = root.append('g'), id = 'clip' + code;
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
      if (!st.view) { st.view = f.properties.COUNTYCODE; st.sel = null; st.selFeature = null; update(); return; }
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
  if (u) {
    const r = u.rows[0];
    s += st.metric === 'turnout' ? `｜投票率 ${pct(u.turnout)}`
      : st.metric === 'bg' && TYPE[st.election] !== 'ref' ? `｜綠−藍 ${signed((u.dpp || 0) - (u.kmt || 0))} 百分點`
      : TYPE[st.election] === 'ref' ? `｜同意 ${pct(u.yes)}`
        : TYPE[st.election] === 'party' ? `｜${r.name} ${pct(r.share)}`
          : `｜${r.name}（${partyName(r.party)}）${pct(r.share)}`;
  }
  const box = document.getElementById('mapwrap').getBoundingClientRect();
  const t = d3.select('#tip').attr('hidden', null).text(s);
  const w = t.node().offsetWidth;
  let x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
  if (x + w > box.width - 4) x = e.clientX - box.left - w - 10;
  t.style('left', x + 'px').style('top', y + 'px');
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
    const d = (u.dpp || 0) - (u.kmt || 0);
    const diff = u.kmt == null && u.dpp == null ? '<td class="num dim">—</td>'
      : `<td class="num" style="color:${d > 0 ? PARTY[DPP] : PARTY[KMT]}">${d > 0 ? '綠' : '藍'} +${Math.abs(d).toFixed(1)}</td>`;
    return `<tr${e === st.election ? ' class="cur"' : ''}><td>${ELECTION[e]}</td>${cell(u.kmt)}${cell(u.dpp)}${diff}</tr>`;
  }).join('');
  return `<h3>${who}的藍綠得票率（%）</h3><table class="cl cmp"><tr><th></th><th>國民黨</th><th>民進黨</th><th>差距</th></tr>${rows}</table>`;
}
function renderCrumb() {
  const c = d3.select('#crumb').html('');
  if (!st.view) { c.text('全國（點選縣市進入）'); return; }
  c.append('a').text('全國').on('click', () => { st.view = null; st.sel = null; st.selFeature = null; update(); });
  c.append('span').text(' › ' + countyName());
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
function renderLegend() {
  const el = d3.select('#legend').html('');
  if (st.metric === 'turnout') {
    el.append('div').text('投票率');
    el.append('div').attr('class', 'grad').style('background', 'linear-gradient(90deg,#f3eef8,#4a1486)');
    el.append('div').attr('class', 'ticks').html('<span>45%</span><span>65%</span><span>85%</span>');
  } else if (st.metric === 'bg') {
    el.append('div').text('民進黨得票率 − 國民黨得票率（百分點）');
    el.append('div').attr('class', 'grad').style('background', `linear-gradient(90deg,${PARTY[KMT]},#f7f7f7,${PARTY[DPP]})`);
    el.append('div').attr('class', 'ticks').html('<span>藍 +30</span><span>0</span><span>綠 +30</span>');
    el.append('div').attr('class', 'note').text('某黨在該選舉未提名時以 0 計');
  } else if (TYPE[st.election] === 'ref') {
    el.append('div').text('同意票占有效票比例');
    el.append('div').attr('class', 'grad').style('background', `linear-gradient(90deg,${NO},#f7f7f7,${YES})`);
    el.append('div').attr('class', 'ticks').html('<span>30%</span><span>50%</span><span>70%</span>');
  } else {
    const rows = tally().rows, main = rows.filter(r => r.color !== OTHER);
    for (const r of main) el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${r.color}"></span>${r.label}`);
    if (main.length < rows.length) el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${OTHER}"></span>其他政黨`);
    el.append('div').attr('class', 'note').text(TYPE[st.election] === 'party'
      ? '以該單位內各黨議員候選人得票加總最高者上色；顏色越深表示領先幅度越大' : '顏色越深表示領先幅度越大');
  }
  el.append('div').attr('class', 'row').html(`<span class="sw" style="background:${NODATA}"></span>無資料`);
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
  const t = tally();
  el.append('div').html(compareHTML(e => st.view ? unit(st.view, e, 'county') : national(e), st.view ? countyName() : '全國'));
  const what = { cand: '最高票政黨', party: '得票最高政黨', ref: '多數意見' }[TYPE[st.election]];
  el.append('h3').text(`各${LEVEL[st.level]}${what}（${fmt(t.n)} 個${LEVEL[st.level]}）`);
  for (const r of t.rows)
    el.append('div').attr('class', 'count').html(`<span class="sw" style="background:${r.color}"></span>${r.label}<span class="n">${fmt(r.n)}</span>`);
  if (t.ties) el.append('div').attr('class', 'count').html(`<span class="sw" style="background:${TIE}"></span>同票<span class="n">${t.ties}</span>`);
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
    el.append('div').attr('class', 'hint').text(st.level === 'village' && !f.properties.VILLNAME
      ? '未編定村里，沒有對應的投開票資料。' : '原始檔中沒有這個單位的資料。');
    return;
  }
  let flags = '';
  if (u.multi) flags += '<div class="flag">此村與鄰近村共用投開票所，數字為合併結果</div>';
  const code = f.properties[CODE[st.level]];
  el.append('div').html(metaHTML(u) + flags + barsHTML(u) + compareHTML(e => unit(code, e, st.level), '此' + LEVEL[st.level]) + candListHTML(u, 12));
}
