'use strict';

// ==================== СОСТОЯНИЕ ====================
const canvas = document.getElementById('graphCanvas');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

const G = { vertices: new Map(), edges: [] }; // id->{x,y,label} , {a,b,w}
let nextId = 1;
let startId = null, endId = null;
let mode = 'edit'; // 'edit' | 'run'
let drag = null; // {fromId, x, y}
let runState = null; // {dist, prev, visited:Set, locked:Set, done, steps, pulse:null}
let pulse = null; // {t0, edges:[{a,b}], dur}
let maxDist = 1;

// ==================== УТИЛИТЫ ====================
const $ = id => document.getElementById(id);
const fmt = d => d === Infinity ? '∞' : String(d);
const distColor = d => {
  if (d === 0 || d === Infinity) return null;
  const t = Math.min(1, d / maxDist);
  const r = Math.round(40 + 180 * t), g = Math.round(80 + 120 * t), b = Math.round(180 - 120 * t);
  return `rgb(${r},${g},${b})`;
};

function vertexAt(x, y) {
  for (const [id, v] of G.vertices) {
    const dx = v.x - x, dy = v.y - y;
    if (dx * dx + dy * dy < 200) return id;
  }
  return null;
}
function edgeBetween(a, b) {
  return G.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
}
function neighbors(id) {
  const list = [];
  for (const e of G.edges) {
    if (e.a === id) list.push({ to: e.b, w: e.w });
    else if (e.b === id) list.push({ to: e.a, w: e.w });
  }
  return list;
}
function reachableAll() {
  if (!startId || G.vertices.size < 2) return false;
  // BFS по связности
  const seen = new Set([startId]), q = [startId];
  while (q.length) for (const n of neighbors(q.shift().to)) {
    const to = n.to;
    if (!seen.has(to)) { seen.add(to); q.push(to); }
  }
  return G.vertices.size === seen.size || [...G.vertices.keys()].every(v => seen.has(v) || v === endId);
}

// ==================== ЭТАЛОННЫЙ РАСЧЁТ ====================
function dijkstraAll(src) {
  const dist = new Map(), prev = new Map(), done = new Set();
  G.vertices.forEach((_, id) => dist.set(id, id === src ? 0 : Infinity));
  while (true) {
    let u = null, best = Infinity;
    for (const [id, d] of dist) if (!done.has(id) && d < best) { best = d; u = id; }
    if (u === null || best === Infinity) break;
    done.add(u);
    for (const { to, w } of neighbors(u)) {
      if (dist.get(to) > best + w) { dist.set(to, best + w); prev.set(to, u); }
    }
  }
  return { dist, prev };
}
function pathTo(prev, src, dst) {
  if (dst === src) return [src];
  const p = []; let cur = dst;
  while (cur !== undefined && cur !== null) { p.unshift(cur); if (cur === src) return p; cur = prev.get(cur); }
  return null;
}

// ==================== ТРЕНАЖЁР ====================
function startRun() {
  if (mode !== 'edit') return;
  if (!startId || !endId || startId === endId) { setStatus('Сначала кликните «Начать»? Задайте старт и цель: двойной клик по вершинам (зелёная — старт, красная — цель).', 'warn'); return; }
  if (G.edges.length === 0) { setStatus('Добавьте хотя бы одно ребро.', 'warn'); return; }
  const ref = dijkstraAll(startId);
  if (ref.dist.get(endId) === Infinity) { setStatus('Цель недостижима от старта — проверьте связность графа.', 'warn'); return; }
  maxDist = Math.max(1, ...[...ref.dist.values()].filter(d => d < Infinity));
  runState = { dist: new Map(), prev: new Map(), visited: new Set(), steps: 0, done: false };
  G.vertices.forEach((_, id) => runState.dist.set(id, id === startId ? 0 : Infinity));
  mode = 'run';
  pulse = null;
  moves.innerHTML = ''; result.innerHTML = '<p class="empty-state">Идёт обход…</p>';
  setStatus(`Старт: вершина ${startId}. Выбирайте вершину с наименьшей меткой. Кликните по ней.`, 'info');
  updatePanels(); draw();
}
function tryStep(id) {
  if (!runState || runState.done) return;
  const rs = runState;
  // Если уже посещена — ошибка
  if (rs.visited.has(id)) { setStatus(`Вершина ${id} уже посещена — её метка финальна.`, 'err'); return; }
  const cur = rs.dist.get(id);
  // Проверка: есть ли невизитированная вершина с меньшей меткой
  let minId = null, minD = Infinity;
  for (const [v, d] of rs.dist) if (!rs.visited.has(v) && d < minD) { minD = d; minId = v; }
  if (cur === Infinity || cur > minD || (minD === Infinity && cur === Infinity)) {
    setStatus(`Ошибка! Есть вершина с меньшей меткой: ${minId} = ${fmt(minD)}, а у ${id} — ${fmt(cur)}. Дейкстра требует жадного выбора минимума.`, 'err');
    logMove(`✗ выбрана ${id} (${fmt(cur)}) — правильно ${minId} (${fmt(minD)})`, 'err');
    return;
  }
  // Посещение
  rs.visited.add(id); rs.steps++;
  logMove(`✓ посетили ${id} (d=${fmt(cur)})`, 'ok');
  for (const { to, w } of neighbors(id)) {
    if (!rs.visited.has(to) && rs.dist.get(to) > cur + w) {
      rs.dist.set(to, cur + w); rs.prev.set(to, id);
      logMove(`  → обновили ${to}: ${fmt(rs.dist.get(to))}`, 'info');
    }
  }
  if (id === endId) {
    rs.done = true;
    const ref = dijkstraAll(startId);
    const path = pathTo(ref.prev, startId, endId);
    if (path && path.length > 0) startPulse(path);
    maxDist = Math.max(1, ...[...ref.dist.values()].filter(d => d < Infinity));
    result.innerHTML = `<p><strong>Дистанция:</strong> ${fmt(ref.dist.get(endId))}</p>` +
      `<p><strong>Путь:</strong> ${path ? path.join(' → ') : '—'}</p>` +
      `<p class="empty-state">Поздравляем! Путь «зажжён» световым импульсом.</p>`;
    setStatus(`Цель достигнута за ${rs.steps} шагов. Нажмите «Начать» для нового прогона или «Сбросить».`, 'ok');
  } else {
    // следующий минимум
    let nId = null, nD = Infinity;
    for (const [v, d] of rs.dist) if (!rs.visited.has(v) && d < nD) { nD = d; nId = v; }
    setStatus(nId === null ? 'Все достижимые вершины посещены.' :
      `Посещена ${id}. Следующая вершина с минимальной меткой: ${nId} = ${fmt(nD)}. Кликните по ней.`, 'info');
  }
  updatePanels(); draw();
}
function resetRun() {
  mode = 'edit'; runState = null; pulse = null;
  result.innerHTML = '<p class="empty-state">Результат появится в конце</p>';
  setStatus('Режим редактирования. Клик — вершина, перетаскивание — ребро.', 'info');
  updatePanels(); draw();
}

// ==================== ОТРИСОВКА ====================
function draw() {
  ctx.clearRect(0, 0, W, H);
  // сетка
  ctx.strokeStyle = 'rgba(120,140,180,0.08)'; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  // рёбра
  for (const e of G.edges) {
    const a = G.vertices.get(e.a), b = G.vertices.get(e.b);
    if (!a || !b) continue;
    const lit = pulse && pulse.edges.some(pe => (pe[0] === e.a && pe[1] === e.b) || (pe[0] === e.b && pe[1] === e.a));
    ctx.strokeStyle = lit ? '#ffd34d' : 'rgba(160,180,220,0.7)';
    ctx.lineWidth = lit ? 4 : 2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    // вес
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    ctx.fillStyle = 'rgba(10,14,26,0.85)';
    ctx.fillRect(mx - 12, my - 10, 24, 18);
    ctx.fillStyle = '#cfe0ff'; ctx.font = '12px monospace'; ctx.textAlign = 'center';
    ctx.fillText(String(e.w), mx, my + 4);
  }
  // световой импульс
  if (pulse) drawPulse();
  // вершины
  for (const [id, v] of G.vertices) {
    const d = runState ? runState.dist.get(id) : (startId === id ? 0 : Infinity);
    const isStart = id === startId, isEnd = id === endId;
    const vis = runState && runState.visited.has(id);
    let fill = isStart ? '#3ddc84' : isEnd ? '#ff6b6b' : '#7aa2ff';
    let ring = null;
    if (mode === 'run' && !isStart && !isEnd && d !== Infinity) {
      const c = distColor(d); if (c) fill = c;
      if (vis) ring = '#ffffff';
    }
    ctx.beginPath(); ctx.arc(v.x, v.y, vis ? 14 : 12, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.fillStyle = '#0a0e1a'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(id), v.x, v.y + 1);
    // метка расстояния
    if (mode === 'run') {
      ctx.fillStyle = 'rgba(220,230,255,0.9)'; ctx.font = '11px monospace';
      ctx.fillText(fmt(d), v.x, v.y - 22);
    }
  }
  // черновик ребра
  if (drag) {
    const a = G.vertices.get(drag.fromId);
    ctx.strokeStyle = 'rgba(255,211,77,0.8)'; ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(drag.x, drag.y); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.textBaseline = 'alphabetic';
}
function drawPulse() {
  const t = Math.min(1, (performance.now() - pulse.t0) / pulse.dur);
  if (t >= 1) { pulse = null; draw(); return; }
  const p = pulse.edges;
  for (let i = 0; i < p.length - 1; i++) {
    const a = G.vertices.get(p[i][0]), b = G.vertices.get(p[i][1]);
    if (!a || !b) continue;
    const lt = Math.max(0, Math.min(1, t * (p.length - 1) - i));
    const x = a.x + (b.x - a.x) * lt, y = a.y + (b.y - a.y) * lt;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, 18);
    gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.4, 'rgba(255,211,77,0.8)'); gr.addColorStop(1, 'rgba(255,211,77,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.fill();
  }
  requestAnimationFrame(draw);
}
function startPulse(path) {
  const edges = [];
  for (let i = 0; i < path.length - 1; i++) edges.push([path[i], path[i + 1]]);
  pulse = { t0: performance.now(), dur: 600 * Math.max(1, edges.length), edges };
  draw();
}

// ==================== ПАНЕЛИ ====================
const status = $('status'), moves = $('moves'), result = $('result'), labels = $('labels');
function setStatus(msg, type = 'info') {
  status.innerHTML = `<p class="status-${type}">${msg}</p>`;
}
function logMove(html, type) {
  const d = document.createElement('div');
  d.className = `move move-${type}`; d.innerHTML = html;
  moves.appendChild(d); moves.scrollTop = moves.scrollHeight;
}
function updatePanels() {
  $('vertexCount').textContent = G.vertices.size;
  $('edgeCount').textContent = G.edges.length;
  $('startVertex').textContent = startId ?? '—';
  $('endVertex').textContent = endId ?? '—';
  if (mode === 'run' && runState) {
    let html = '';
    for (const [id, v] of [...G.vertices.entries()].sort((a, b) => a[0] - b[0])) {
      const d = runState.dist.get(id);
      html += `<span class="label-chip ${runState.visited.has(id) ? 'visited' : ''}">v${id}: ${fmt(d)}</span> `;
    }
    labels.innerHTML = html || '<p class="empty-state">Нет вершин</p>';
  } else {
    labels.innerHTML = '<p class="empty-state">Метки появятся при запуске</p>';
  }
}

// ==================== ВВОД ====================
function pos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
canvas.addEventListener('click', e => {
  if (mode !== 'edit') { setStatus('Сначала нажмите «Сбросить», чтобы вернуться к редактированию.', 'warn'); return; }
  const { x, y } = pos(e), id = vertexAt(x, y);
  if (id === null) {
    id = nextId++;
    G.vertices.set(id, { x, y });
    setStatus(`Добавлена вершина ${id}.`, 'ok');
  } else if (drag && drag.fromId !== id) {
    const a = drag.fromId, b = id;
    if (!edgeBetween(a, b)) {
      const w = Math.max(1, Math.round(Math.hypot(G.vertices.get(a).x - G.vertices.get(b).x, G.vertices.get(a).y - G.vertices.get(b).y) / 20));
      G.edges.push({ a, b, w });
      setStatus(`Ребро ${a}–${b} с весом ${w}. Перетащите ещё или кликните в пустое место.`, 'ok');
    } else setStatus('Такое ребро уже существует.', 'warn');
    drag = null; updatePanels(); draw(); return;
  }
  updatePanels(); draw();
});
canvas.addEventListener('mousedown', e => {
  if (mode !== 'edit') return;
  const { x, y } = pos(e), id = vertexAt(x, y);
  if (id !== null) drag = { fromId: id, x, y };
});
canvas.addEventListener('mousemove', e => { if (drag) { const p = pos(e); drag.x = p.x; drag.y = p.y; draw(); } });
canvas.addEventListener('mouseup', () => { if (drag) { /* клик без цели — просто сброс */ drag = null; draw(); } });
canvas.addEventListener('dblclick', e => {
  if (mode !== 'edit') return;
  const id = vertexAt(...Object.values(pos(e)));
  if (id === null) return;
  if (startId === id) startId = null;
  else if (endId === id) endId = null;
  else if (!startId) startId = id;
  else if (!endId) endId = id;
  else startId = id; // перезапись старта
  setStatus(`Старт: ${startId ?? '—'}, цель: ${endId ?? '—'}.`, 'info');
  updatePanels(); draw();
});
canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (mode !== 'edit') return;
  const id = vertexAt(...Object.values(pos(e)));
  if (id === null) return;
  for (let i = G.edges.length - 1; i >= 0; i--)
    if (G.edges[i].a === id || G.edges[i].b === id) G.edges.splice(i, 1);
  G.vertices.delete(id);
  if (startId === id) startId = null;
  if (endId === id) endId = null;
  updatePanels(); draw();
});

// ==================== КНОПКИ ====================
$('startBtn').addEventListener('click', startRun);
$('resetBtn').addEventListener('click', resetRun);
$('clearBtn').addEventListener('click', () => {
  if (mode !== 'edit') resetRun();
  G.vertices.clear(); G.edges = []; nextId = 1; startId = endId = null;
  moves.innerHTML = '<p class="empty-state">Ходы будут показаны здесь</p>';
  result.innerHTML = '<p class="empty-state">Результат появится в конце</p>';
  labels.innerHTML = '<p class="empty-state">Метки появятся при запуске</p>';
  setStatus('Граф очищен. Рисуйте новый.', 'info');
  updatePanels(); draw();
});

setStatus('Рисуйте граф: клик — вершина, перетаскивание между вершинами — ребро. Двойной клик — старт/цель, ПКМ — удалить.', 'info');
updatePanels(); draw();
