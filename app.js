(function () {
  'use strict';

  // ---------- Utilities ----------
  const byId = (id) => document.getElementById(id);
  const fmtDate = (d) => new Date(d).toISOString().slice(0, 10);
  const today = () => fmtDate(new Date());
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);
  const toHours = (h, m, s) => h + m / 60 + s / 3600;
  const round1 = (n) => Math.round(n * 10) / 10;

  // ---------- Storage ----------
  const STORAGE_KEY = 'study_challenges_v1';
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { challenges: [] };
      const data = JSON.parse(raw);
      if (!Array.isArray(data.challenges)) return { challenges: [] };
      return data;
    } catch (_) {
      return { challenges: [] };
    }
  }
  function saveState(state) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // ---------- Model ----------
  /** Challenge shape:
   * { id, name, targets: { hours, days, topics, questions }, startDate, endDate|null,
   *   logs: [{ date: 'YYYY-MM-DD', hours: number }], deleted?: boolean }
   */
  let state = loadState();

  function createChallenge({ name, targetHours, targetDays, targetTopics, targetQuestions, startDate }) {
    const challenge = {
      id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: name.trim(),
      targets: {
        hours: Number(targetHours),
        days: Number(targetDays),
        topics: (targetTopics || '').trim(),
        questions: Number(targetQuestions || 0),
      },
      startDate: startDate,
      endDate: null,
      logs: [],
      deleted: false,
    };
    state.challenges.unshift(challenge);
    saveState(state);
    return challenge.id;
  }

  function deleteChallenge(id) {
    const c = state.challenges.find((x) => x.id === id);
    if (!c) return;
    c.deleted = true;
    saveState(state);
  }

  function addLog({ challengeId, date, h, m, s, q }) {
    const c = state.challenges.find((x) => x.id === challengeId && !x.deleted);
    if (!c) return;
    const hours = toHours(Number(h || 0), Number(m || 0), Number(s || 0));
    if (hours <= 0) return;
    const existing = c.logs.find((l) => l.date === date);
    if (existing) {
      existing.hours = round1(existing.hours + hours);
      existing.questions = (existing.questions || 0) + (Number(q || 0) || 0);
    } else c.logs.push({ date, hours: round1(hours), questions: Number(q || 0) || 0 });
    // sort logs by date asc
    c.logs.sort((a, b) => a.date.localeCompare(b.date));
    saveState(state);
  }

  // ---------- Metrics ----------
  function totalHours(ch) {
    return round1(sum(ch.logs.map((l) => l.hours)));
  }
  function elapsedDays(ch) {
    const start = new Date(ch.startDate);
    const end = new Date(ch.endDate || today());
    return Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));
  }
  function remainingDays(ch) {
    const rem = ch.targets.days - elapsedDays(ch);
    return rem < 0 ? 0 : rem;
  }
  function percentComplete(ch) {
    if (ch.targets.hours <= 0) return 0;
    return clamp(Math.round((totalHours(ch) / ch.targets.hours) * 100), 0, 100);
  }
  function requiredHoursPerDay(ch) {
    const remHours = Math.max(0, ch.targets.hours - totalHours(ch));
    const remDays = Math.max(1, remainingDays(ch));
    return round1(remHours / remDays);
  }
  function statusOf(ch) {
    const pct = percentComplete(ch);
    const remDays = remainingDays(ch);
    if (pct >= 100) return 'Completed';
    if (remDays === 0 && pct < 100) return 'Failed';
    return 'In Progress';
  }

  // Streaks
  function buildStudySet(ch) {
    const set = new Set();
    for (const l of ch.logs) if (l.hours > 0) set.add(l.date);
    return set;
  }
  function bestStreak(ch) {
    const days = ch.logs.map((l) => l.date).sort();
    if (days.length === 0) return 0;
    let best = 0, current = 0, prev = null;
    for (const d of days) {
      if (!prev) { current = 1; best = Math.max(best, current); prev = d; continue; }
      const next = new Date(prev); next.setDate(next.getDate() + 1);
      const nextStr = fmtDate(next);
      if (d === nextStr) current += 1; else current = 1;
      best = Math.max(best, current); prev = d;
    }
    return best;
  }

  // ---------- UI ----------
  const sections = Array.from(document.querySelectorAll('.panel'));
  const tabButtons = Array.from(document.querySelectorAll('.tab'));
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.getAttribute('data-target');
      sections.forEach((s) => s.classList.toggle('active', '#' + s.id === target));
      // Re-render visible panels (important for canvas sizing when becoming visible)
      refreshAll(byId('active-challenge') ? byId('active-challenge').value : undefined);
    });
  });

  // Default dates
  const startDateInput = byId('start-date');
  const logDateInput = byId('log-date');
  startDateInput.value = today();
  logDateInput.value = today();

  // Create challenge form
  const createForm = byId('create-form');
  createForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = byId('challenge-name').value;
    const targetHours = parseFloat(byId('target-hours').value);
    const targetDays = parseInt(byId('target-days').value, 10);
    const targetTopics = byId('target-topics').value;
    const targetQuestions = parseInt(byId('target-questions').value || '0', 10);
    const startDate = byId('start-date').value || today();

    if (!name || targetHours <= 0 || targetDays <= 0) return;
    const id = createChallenge({ name, targetHours, targetDays, targetTopics, targetQuestions, startDate });
    createForm.reset();
    startDateInput.value = today();
    // Switch to Daily Progress for quick logging
    document.querySelector('.tab[data-target="#progress"]').click();
    refreshAll(id);
  });

  // Log form
  const logForm = byId('log-form');
  const activeSelect = byId('active-challenge');
  // Re-render views when switching active challenge
  if (activeSelect) {
    activeSelect.addEventListener('change', () => {
      refreshAll(activeSelect.value);
    });
  }
  logForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const challengeId = activeSelect.value;
    if (!challengeId) return;
    const date = logDateInput.value || today();
    addLog({
      challengeId,
      date,
      h: parseInt(byId('log-hours').value || '0', 10),
      m: parseInt(byId('log-mins').value || '0', 10),
      s: parseInt(byId('log-secs').value || '0', 10),
      q: parseInt(byId('log-questions').value || '0', 10),
    });
    byId('log-hours').value = 0; byId('log-mins').value = 0; byId('log-secs').value = 0; byId('log-questions').value = 0;
    refreshAll(challengeId);
  });

  // Populate select
  function renderActiveSelect(preferId) {
    const items = state.challenges.filter((c) => !c.deleted);
    activeSelect.innerHTML = '';
    for (const c of items) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      activeSelect.appendChild(opt);
    }
    const chosen = items.find((c) => c.id === preferId) || items[0];
    activeSelect.value = chosen ? chosen.id : '';
  }

  // Metrics
  function renderMetrics() {
    const metrics = byId('metrics');
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    if (!ch) { metrics.innerHTML = '<div class="subtle">No active challenge.</div>'; return; }
    const total = totalHours(ch);
    const pct = percentComplete(ch);
    const remDays = remainingDays(ch);
    const req = requiredHoursPerDay(ch);
    const elapsed = elapsedDays(ch);
    metrics.innerHTML = `
      <div class="metric"><div class="label">Total hours</div><div class="value">${total} h</div></div>
      <div class="metric"><div class="label">Progress</div><div class="value">${pct}%</div></div>
      <div class="metric"><div class="label">Remaining days</div><div class="value">${remDays}</div></div>
      <div class="metric"><div class="label">Required h/day</div><div class="value">${req}</div></div>
      <div class="metric"><div class="label">Elapsed days</div><div class="value">${elapsed}</div></div>
    `;
  }

  // Entries list with edit/delete
  function renderEntries() {
    const root = byId('entries');
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    if (!root) return;
    if (!ch) { root.innerHTML = '<div class="subtle">No entries.</div>'; return; }

    if (ch.logs.length === 0) { root.innerHTML = '<div class="subtle">No entries yet.</div>'; return; }

    const container = document.createElement('div');
    container.className = 'entries-container';

    // Header
    const header = document.createElement('div');
    header.className = 'entry-row entry-header';
    const hDate = document.createElement('div'); hDate.textContent = 'Date';
    const hHours = document.createElement('div'); hHours.textContent = 'Hours';
    const hQs = document.createElement('div'); hQs.textContent = 'Questions';
    const hEdit = document.createElement('div'); hEdit.textContent = '';
    const hDel = document.createElement('div'); hDel.textContent = '';
    header.appendChild(hDate); header.appendChild(hHours); header.appendChild(hQs); header.appendChild(hEdit); header.appendChild(hDel);
    container.appendChild(header);

    // Latest first
    for (const l of ch.logs.slice().sort((a,b)=>b.date.localeCompare(a.date))) {
      const row = document.createElement('div');
      row.className = 'entry-row';

      const dateInput = document.createElement('input');
      dateInput.type = 'date';
      dateInput.value = l.date;
      dateInput.className = 'entry-date';

      const hoursInput = document.createElement('input');
      hoursInput.type = 'number';
      hoursInput.min = '0';
      hoursInput.step = '0.1';
      hoursInput.value = String(l.hours);
      hoursInput.className = 'entry-hours';

      const qInput = document.createElement('input');
      qInput.type = 'number';
      qInput.min = '0';
      qInput.step = '1';
      qInput.value = String(l.questions || 0);
      qInput.className = 'entry-questions';

      const saveBtn = document.createElement('button');
      saveBtn.textContent = 'Save';
      saveBtn.className = 'primary';
      saveBtn.addEventListener('click', () => {
        const newDate = dateInput.value;
        let newHours = parseFloat(hoursInput.value);
        let newQs = parseInt(qInput.value || '0', 10);
        if (!newDate || isNaN(newHours) || newHours < 0 || isNaN(newQs) || newQs < 0) return;
        newHours = round1(newHours);
        // Update or move entry
        const existing = ch.logs.find((x) => x.date === l.date);
        if (existing) { existing.hours = newHours; existing.questions = newQs; }
        if (newDate !== l.date) {
          // If date changed, ensure uniqueness per date
          ch.logs = ch.logs.filter((x) => x !== existing);
          const target = ch.logs.find((x) => x.date === newDate);
          if (target) { target.hours = round1((target.hours || 0) + newHours); target.questions = (target.questions || 0) + newQs; }
          else ch.logs.push({ date: newDate, hours: newHours, questions: newQs });
        }
        ch.logs.sort((a,b)=>a.date.localeCompare(b.date));
        saveState(state);
        refreshAll(ch.id);
      });

      const delBtn = document.createElement('button');
      delBtn.textContent = 'Delete';
      delBtn.className = 'danger';
      delBtn.addEventListener('click', () => {
        if (!confirm('Delete this entry?')) return;
        // One entry per date; remove by date
        ch.logs = ch.logs.filter((x) => x.date !== l.date);
        saveState(state);
        refreshAll(ch.id);
      });

      row.appendChild(dateInput);
      row.appendChild(hoursInput);
      row.appendChild(qInput);
      row.appendChild(saveBtn);
      row.appendChild(delBtn);
      container.appendChild(row);
    }

    root.innerHTML = '';
    root.appendChild(container);
  }

  // Analytics
  function renderAnalytics() {
    const root = byId('analytics-metrics');
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    if (!ch) { root.innerHTML = '<div class="subtle">No data.</div>'; return; }

    const total = totalHours(ch);
    const elapsed = elapsedDays(ch);
    const avgOverall = round1(total / Math.max(1, elapsed));

    // Build last 7 days series
    const end = new Date(today());
    const start = new Date(end); start.setDate(end.getDate() - 6);
    const map = new Map(ch.logs.map((l) => [l.date, l.hours]));
    let last7 = 0;
    let bestDayHours = 0;
    let bestDayDate = null;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const ds = fmtDate(d);
      const v = map.get(ds) || 0;
      last7 += v;
      if (v > bestDayHours) { bestDayHours = v; bestDayDate = ds; }
    }
    const avg7 = round1(last7 / 7);

    // If best day not within last 7 days, search all logs
    if (bestDayDate === null) {
      for (const l of ch.logs) if (l.hours > bestDayHours) { bestDayHours = l.hours; bestDayDate = l.date; }
    }

    // Previous 7 days (for WoW trend)
    const prevEnd = new Date(end); prevEnd.setDate(end.getDate() - 7);
    const prevStart = new Date(prevEnd); prevStart.setDate(prevEnd.getDate() - 6);
    let prev7 = 0;
    for (let d = new Date(prevStart); d <= prevEnd; d.setDate(d.getDate() + 1)) {
      const ds = fmtDate(d);
      prev7 += map.get(ds) || 0;
    }
    const avgPrev7 = round1(prev7 / 7);
    const wowDiff = round1(avg7 - avgPrev7);
    const wowPct = avgPrev7 > 0 ? Math.round(((avg7 - avgPrev7) / avgPrev7) * 100) : (avg7 > 0 ? 100 : 0);

    // Consistency and streaks
    const daysStudied = ch.logs.filter((l) => l.hours > 0).length;
    const consistencyPct = Math.round((daysStudied / Math.max(1, elapsed)) * 100);

    function computeCurrentStreak() {
      if (ch.logs.length === 0) return 0;
      const studied = new Set(ch.logs.filter((l) => l.hours > 0).map((l) => l.date));
      let streak = 0;
      const cur = new Date(today());
      // Walk backwards from today until a non-studied day
      for (let d = new Date(cur); ; d.setDate(d.getDate() - 1)) {
        const ds = fmtDate(d);
        if (studied.has(ds)) streak += 1; else break;
      }
      return streak;
    }
    const curStreak = computeCurrentStreak();
    const bestStr = bestStreak(ch);

    // Median of study-day hours (only non-zero days)
    function median(values) {
      if (!values.length) return 0;
      const arr = values.slice().sort((a, b) => a - b);
      const mid = Math.floor(arr.length / 2);
      return arr.length % 2 ? arr[mid] : round1((arr[mid - 1] + arr[mid]) / 2);
    }
    const medianStudy = median(ch.logs.filter((l) => l.hours > 0).map((l) => l.hours));

    const remainingH = Math.max(0, ch.targets.hours - total);
    const pace = avg7 > 0 ? avg7 : avgOverall;
    let projected = '—';
    if (pace > 0) {
      const daysNeeded = Math.ceil(remainingH / pace);
      const proj = new Date(today());
      proj.setDate(proj.getDate() + daysNeeded);
      projected = fmtDate(proj);
    }
    const reqPerDay = requiredHoursPerDay(ch);
    const onTrack = pace >= reqPerDay;
    const onTrackCls = onTrack ? 'ok' : 'warn';
    const onTrackLabel = onTrack ? 'On track' : 'Needs push';
    const daysAtPace = pace > 0 ? Math.ceil(remainingH / pace) : '—';

    root.innerHTML = `
      <div class="metric"><div class="label">Avg h/day (overall)</div><div class="value">${avgOverall}</div></div>
      <div class="metric"><div class="label">Avg h/day (last 7d)</div><div class="value">${avg7}</div></div>
      <div class="metric"><div class="label">Best day</div><div class="value">${round1(bestDayHours)} h ${bestDayDate ? '(' + bestDayDate.slice(5) + ')' : ''}</div></div>
      <div class="metric"><div class="label">Projected finish</div><div class="value">${projected}</div></div>
      <div class="metric"><div class="label">Pace vs required</div><div class="value"><span class="pill ${onTrackCls}">${onTrackLabel}</span> <span style="margin-left:8px; color: var(--muted);">${pace} vs ${reqPerDay} h/d</span></div></div>
      <div class="metric"><div class="label">Total days studied</div><div class="value">${daysStudied}</div></div>
      <div class="metric"><div class="label">Consistency</div><div class="value">${consistencyPct}%</div></div>
      <div class="metric"><div class="label">Current streak</div><div class="value">${curStreak} d</div></div>
      <div class="metric"><div class="label">Best streak</div><div class="value">${bestStr} d</div></div>
      <div class="metric"><div class="label">WoW avg change</div><div class="value">${wowDiff} h/d (${wowPct}%)</div></div>
      <div class="metric"><div class="label">Median study day</div><div class="value">${medianStudy} h</div></div>
      <div class="metric"><div class="label">Hours remaining</div><div class="value">${round1(remainingH)}</div></div>
      <div class="metric"><div class="label">Days to finish (pace)</div><div class="value">${daysAtPace}</div></div>
    `;
  }

  // Chart (vanilla canvas bar chart)
  function renderChart() {
    const canvas = document.getElementById('hours-chart');
    const ctx = canvas.getContext('2d');
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    // Ensure canvas has a usable size even if hidden previously
    const clientW = canvas.clientWidth || 300;
    const clientH = canvas.clientHeight || 140;
    const w = (canvas.width = clientW);
    const h = (canvas.height = clientH);
    ctx.clearRect(0, 0, w, h);
    if (!ch || ch.logs.length === 0) return;

    // Build last 7 days series from start to today
    const end = new Date(today());
    const start = new Date(end); start.setDate(end.getDate() - 6);
    const labels = [];
    const dates = [];
    const values = [];
    const map = new Map(ch.logs.map((l) => [l.date, l.hours]));
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const ds = fmtDate(d);
      labels.push(String(d.getDate()));
      dates.push(ds);
      values.push(map.get(ds) || 0);
    }
    const pad = 28;
    const req = requiredHoursPerDay(ch);
    const maxVal = Math.max(1, Math.max(...values, req));
    const colW = (w - pad * 2) / values.length;
    const barW = Math.max(2, colW - 6);

    function yFor(val) {
      return h - pad - ((h - pad * 2) * val) / maxVal;
    }

    function roundedRect(x, y, width, height, radius) {
      const r = Math.min(radius, width / 2, height / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + width - r, y);
      ctx.quadraticCurveTo(x + width, y, x + width, y + r);
      ctx.lineTo(x + width, y + height - r);
      ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
      ctx.lineTo(x + r, y + height);
      ctx.quadraticCurveTo(x, y + height, x, y + height - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }

    function drawChart(hoverIdx) {
      ctx.clearRect(0, 0, w, h);
      // background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, '#1b2431');
      bgGrad.addColorStop(1, '#101823');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);
      // gridlines
      ctx.strokeStyle = '#223041';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      const ticks = 4;
      for (let t = 1; t <= ticks; t++) {
        const y = pad + ((h - pad * 2) * t) / (ticks + 1);
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(w - pad, y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // axes
      ctx.strokeStyle = '#2a3a4e';
      ctx.beginPath();
      ctx.moveTo(pad, pad);
      ctx.lineTo(pad, h - pad);
      ctx.lineTo(w - pad, h - pad);
      ctx.stroke();

      // required per day line
      const yReq = yFor(req);
      ctx.strokeStyle = '#ffb020';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(pad, yReq);
      ctx.lineTo(w - pad, yReq);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffe0a3';
      ctx.font = '12px Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
      ctx.fillText(`Req ${req} h`, w - pad - 70, Math.max(pad + 12, yReq - 6));

      // bars
      const barGrad = ctx.createLinearGradient(0, pad, 0, h - pad);
      barGrad.addColorStop(0, '#81c9ff');
      barGrad.addColorStop(1, '#4aa6ef');
      const todayIdx = dates.findIndex((d) => d === today());
      for (let i = 0; i < values.length; i++) {
        const x = pad + i * colW + (colW - barW) / 2;
        const bh = Math.max(2, ((h - pad * 2) * values[i]) / maxVal);
        const y = h - pad - bh;
        const isHover = i === hoverIdx;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowBlur = isHover ? 12 : 6;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = isHover ? '#8fd0ff' : barGrad;
        roundedRect(x, y, barW, bh, Math.min(6, barW / 2));
        ctx.fill();
        ctx.restore();
        if (i === todayIdx) {
          ctx.strokeStyle = '#b3e0ff';
          ctx.lineWidth = 1.5;
          roundedRect(x, y, barW, bh, Math.min(6, barW / 2));
          ctx.stroke();
        }
        // value label
        ctx.fillStyle = '#e8f0f8';
        ctx.font = '10px Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
        const val = values[i];
        const valText = Number.isInteger(val) ? String(val) : String(round1(val));
        const twv = ctx.measureText(valText).width;
        const ty = Math.min(h - pad - 2, y - 4);
        ctx.fillText(valText, x + barW / 2 - twv / 2, ty);
      }

      // 7-day moving average line (over shown window)
      const avgVals = [];
      for (let i = 0; i < values.length; i++) {
        const startIdx = Math.max(0, i - 6);
        const slice = values.slice(startIdx, i + 1);
        const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
        avgVals.push(avg);
      }
      ctx.strokeStyle = '#b3e0ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < avgVals.length; i++) {
        const xCenter = pad + i * colW + colW / 2;
        const y = yFor(avgVals[i]);
        if (i === 0) ctx.moveTo(xCenter, y); else ctx.lineTo(xCenter, y);
      }
      ctx.stroke();

      // x-axis labels (day of month)
      ctx.fillStyle = '#9fb1c6';
      ctx.font = '10px Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
      for (let i = 0; i < labels.length; i++) {
        const xCenter = pad + i * colW + colW / 2;
        ctx.fillText(labels[i], xCenter - 6, h - pad + 12);
      }

      // tooltip
      if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < values.length) {
        const v = values[hoverIdx];
        const label = dates[hoverIdx];
        const xCenter = pad + hoverIdx * colW + colW / 2;
        const y = yFor(v);
        const overRatio = req > 0 ? v / req : 0;
        const emoji = overRatio >= 1.2 ? '🔥' : (overRatio >= 0.8 ? '👍' : (v > 0 ? '😢' : '—'));
        const valText = Number.isInteger(v) ? String(v) : String(round1(v));
        const text = `${label}  ${emoji}  ${valText} h`;
        ctx.font = '12px Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
        const tw = ctx.measureText(text).width + 16;
        const th = 26;
        const tx = Math.min(w - pad - tw, Math.max(pad, xCenter - tw / 2));
        const ty = Math.max(pad + th, y - 10);
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = '#0e141c';
        ctx.strokeStyle = '#2a3a4e';
        ctx.lineWidth = 1;
        roundedRect(tx, ty - th, tw, th, 8);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#e8f0f8';
        ctx.fillText(text, tx + 8, ty - 8);
      }
    }

    // initial draw
    drawChart();

    // wire hover only once
    if (!canvas._wiredHover) {
      canvas.addEventListener('mousemove', (ev) => {
        const rect = canvas.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        if (x < pad || x > w - pad || y < pad || y > h - pad) { drawChart(); return; }
        const idx = Math.floor((x - pad) / colW);
        drawChart(idx);
      });
      canvas.addEventListener('mouseleave', () => drawChart());
      canvas._wiredHover = true;
    }
  }

  // Performance Calendar (month view, emoji-based rating vs required hours per day)
  function renderPerformanceCalendar() {
    const root = byId('perf-calendar');
    if (!root) return;
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    root.innerHTML = '';
    if (!ch) return;

    const req = requiredHoursPerDay(ch);
    const map = new Map(ch.logs.map((l) => [l.date, l.hours]));

    // Build current month grid
    const todayDate = new Date(today());
    const monthStart = new Date(todayDate.getFullYear(), todayDate.getMonth(), 1);
    const monthEnd = new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0);
    const frag = document.createDocumentFragment();
    for (let d = new Date(monthStart); d <= monthEnd; d.setDate(d.getDate() + 1)) {
      const ds = fmtDate(d);
      const v = map.get(ds) || 0;
      const ratio = req > 0 ? v / req : 0;
      const div = document.createElement('div');
      const isFuture = d > todayDate;
      let cls = 'day';
      if (isFuture) {
        cls += ' future';
        div.className = cls + ' emoji-cell';
        div.textContent = String(d.getDate());
        div.title = `${ds} • upcoming`;
      } else {
        let emoji = '😐';
        if (ratio >= 1.2) { emoji = '🔥'; cls += ' great'; }
        else if (ratio >= 0.8) { emoji = '👍'; cls += ' good'; }
        else if (ratio > 0) { emoji = '😢'; cls += ' bad'; }
        else { emoji = '—'; cls += ' bad'; }
        div.className = cls + ' emoji-cell';
        div.textContent = emoji;
        div.title = `${ds} • ${v} h (req ${req} h)`;
      }
      const num = document.createElement('div');
      num.className = 'day-num';
      num.textContent = String(d.getDate());
      div.appendChild(num);
      frag.appendChild(div);
    }
    root.appendChild(frag);

    // Legend
    const legend = document.createElement('div');
    legend.className = 'perf-legend';
    legend.innerHTML = `
      <span class="perf-key"><span>🔥</span> 20% above</span>
      <span class="perf-key"><span>👍</span> within ±20%</span>
      <span class="perf-key"><span>😢</span> below</span>
    `;
    root.appendChild(legend);
  }

  // Progress Pie Chart
  function renderProgressPie() {
    const canvas = document.getElementById('progress-pie');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    const clientW = canvas.clientWidth || 260;
    const clientH = canvas.clientHeight || 160;
    const w = (canvas.width = clientW);
    const h = (canvas.height = clientH);
    ctx.clearRect(0, 0, w, h);
    if (!ch) return;

    const completed = Math.min(ch.targets.hours, Math.max(0, totalHours(ch)));
    const remaining = Math.max(0, ch.targets.hours - completed);
    const total = Math.max(1, ch.targets.hours);
    const pct = completed / total;

    // classic simple pie
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) / 2 - 8;

    // background circle
    ctx.fillStyle = '#1f2a37';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // completed slice
    const start = -Math.PI / 2;
    const endCompleted = start + Math.PI * 2 * pct;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.fillStyle = '#5ab0ff';
    ctx.arc(cx, cy, r, start, endCompleted);
    ctx.closePath();
    ctx.fill();

    // center label
    ctx.fillStyle = '#e8f0f8';
    ctx.font = '600 18px Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const percentText = String(clamp(Math.round((completed / total) * 100), 0, 100)) + '%';
    ctx.fillText(percentText, cx, cy);
  }

  // Streaks and calendar
  function renderRecords() {
    const root = byId('daily-records');
    if (!root) return;
    const id = activeSelect.value;
    const ch = state.challenges.find((x) => x.id === id);
    if (!ch) { root.innerHTML = '<div class="subtle">No data.</div>'; return; }
    const start = new Date(ch.startDate);
    const end = new Date(ch.endDate || today());
    const map = new Map(ch.logs.map((l) => [l.date, l]));
    const container = document.createElement('div');
    container.className = 'records-list';
    // header
    const header = document.createElement('div');
    header.className = 'record-row record-header';
    header.innerHTML = '<div>Date</div><div>Hours</div><div>Questions</div>';
    container.appendChild(header);
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const ds = fmtDate(d);
      const rec = map.get(ds) || { hours: 0, questions: 0 };
      const row = document.createElement('div');
      row.className = 'record-row';
      row.innerHTML = `<div>${ds}</div><div>${rec.hours || 0}</div><div>${rec.questions || 0}</div>`;
      container.appendChild(row);
    }
    root.innerHTML = '';
    root.appendChild(container);
  }

  // History / My Challenges
  function renderHistory() {
    const root = byId('challenge-list');
    const items = state.challenges.filter((c) => !c.deleted);
    if (items.length === 0) {
      root.innerHTML = '<div class="subtle">No challenges yet. Create one to begin.</div>';
      return;
    }
    root.innerHTML = '';
    for (const ch of items) {
      const status = statusOf(ch);
      const total = totalHours(ch);
      const container = document.createElement('div');
      container.className = 'challenge-item';
      const left = document.createElement('div');
      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.gap = '8px';

      const head = document.createElement('div');
      head.className = 'challenge-head';
      const name = document.createElement('div');
      name.textContent = ch.name;
      name.style.fontWeight = '600';
      const badge = document.createElement('span');
      badge.className = 'status ' + (status === 'Completed' ? 'ok' : status === 'In Progress' ? 'warn' : 'err');
      badge.textContent = status;
      head.appendChild(name);
      head.appendChild(badge);

      const meta = document.createElement('div');
      meta.className = 'challenge-meta';
      meta.innerHTML = `
        <span>Start: ${ch.startDate}</span>
        <span>End: ${ch.endDate ? ch.endDate : '—'}</span>
        <span>Target: ${ch.targets.hours} h / ${ch.targets.days} d</span>
        <span>Completed: ${total} h</span>
      `;

      left.appendChild(head);
      left.appendChild(meta);

      const openBtn = document.createElement('button');
      openBtn.className = 'primary';
      openBtn.textContent = 'Open';
      openBtn.addEventListener('click', () => {
        // switch to progress tab and select this challenge
        const tab = document.querySelector('.tab[data-target="#progress"]');
        if (tab) tab.click();
        activeSelect.value = ch.id;
        refreshAll(ch.id);
      });

      const del = document.createElement('button');
      del.className = 'danger';
      del.textContent = 'Delete';
      del.addEventListener('click', () => {
        if (confirm('Delete this challenge?')) {
          deleteChallenge(ch.id);
          refreshAll();
        }
      });
      // Report button for completed challenges
      if (status === 'Completed') {
        const reportBtn = document.createElement('button');
        reportBtn.textContent = 'Report PDF';
        reportBtn.addEventListener('click', () => openReportWindow(ch));
        right.appendChild(reportBtn);
      }
      right.appendChild(openBtn);
      right.appendChild(del);

      container.appendChild(left);
      container.appendChild(right);
      root.appendChild(container);
    }
  }

  function openReportWindow(ch) {
    const wnd = window.open('', '_blank');
    if (!wnd) { alert('Popup blocked. Allow popups to open the report.'); return; }
    const req = requiredHoursPerDay(ch);
    const startDate = new Date(ch.startDate);
    const endDate = new Date(ch.endDate || today());
    const logMap = new Map(ch.logs.map((l) => [l.date, l]));
    const todayStr = today();

    function cellFor(d) {
      const ds = fmtDate(d);
      const l = logMap.get(ds);
      const hours = l ? l.hours : 0;
      const qs = l ? (l.questions || 0) : 0;
      const ratio = req > 0 ? hours / req : 0;
      const emoji = d > new Date(todayStr) ? '' : (ratio >= 1.2 ? '🔥' : (ratio >= 0.8 ? '👍' : (hours > 0 ? '😢' : '—')));
      return `<div class="day ${hours===0?'bad':ratio>=1.2?'great':ratio>=0.8?'good':'bad'}"><div class="num">${d.getDate()}</div><div class="em">${emoji}</div></div>`;
    }

    function renderMonthGrid(year, month) {
      const first = new Date(year, month, 1);
      const last = new Date(year, month + 1, 0);
      let html = '<div class="cal-grid">';
      for (let d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) html += cellFor(d);
      html += '</div>';
      return html;
    }

    function renderRecordsTable() {
      let rows = '';
      for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
        const ds = fmtDate(d);
        const l = logMap.get(ds);
        rows += `<tr><td>${ds}</td><td>${l?l.hours:0}</td><td>${l?(l.questions||0):0}</td></tr>`;
      }
      return `<table class="records"><thead><tr><th>Date</th><th>Hours</th><th>Questions</th></tr></thead><tbody>${rows}</tbody></table>`;
    }

    const monthTitle = new Date(startDate.getFullYear(), startDate.getMonth(), 1).toISOString().slice(0,7);
    const doc = `<!doctype html><html><head><meta charset="utf-8"/><title>Challenge Report</title>
      <style>
        body{font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#0b0f14;color:#e8f0f8;margin:0;padding:24px}
        h1{margin:0 0 6px 0;font-size:20px}
        .muted{color:#9fb1c6;font-size:12px;margin-bottom:16px}
        .card{background:#121821;border:1px solid #1f2a37;border-radius:12px;padding:16px;margin-bottom:16px}
        .cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
        .day{position:relative;aspect-ratio:1/1;border:1px solid #1f2a37;border-radius:8px;display:flex;align-items:center;justify-content:center;background:#0e141c}
        .day .num{position:absolute;top:4px;right:6px;font-size:10px;color:#9fb1c6}
        .day .em{font-size:16px}
        .day.good{background:#1e3a2a;border-color:#2a4b38}
        .day.great{background:#1b3a32;border-color:#2a5a4b}
        .day.bad{background:#3a2126;border-color:#4a2a2a}
        table.records{width:100%;border-collapse:collapse}
        table.records th,table.records td{border:1px solid #1f2a37;padding:8px 10px;text-align:left}
        table.records thead th{color:#9fb1c6;font-weight:600;background:#0e141c}
      </style>
    </head><body>
      <div class="card">
        <h1>${ch.name}</h1>
        <div class="muted">Start: ${ch.startDate} &nbsp; End: ${ch.endDate || '—'} &nbsp; Target: ${ch.targets.hours} h / ${ch.targets.days} d</div>
        <div class="muted">Report month: ${monthTitle}</div>
      </div>
      <div class="card">
        <h2 style="margin:0 0 8px 0;font-size:16px;color:#9fb1c6">Performance Calendar</h2>
        ${renderMonthGrid(startDate.getFullYear(), startDate.getMonth())}
      </div>
      <div class="card">
        <h2 style="margin:0 0 8px 0;font-size:16px;color:#9fb1c6">Daily Records</h2>
        ${renderRecordsTable()}
      </div>
      <script>window.onload=()=>{setTimeout(()=>window.print(),200)}</script>
    </body></html>`;
    wnd.document.open();
    wnd.document.write(doc);
    wnd.document.close();
  }

  // ---------- Backup / Restore ----------
  function isValidChallenge(candidate) {
    if (!candidate || typeof candidate !== 'object') return false;
    if (typeof candidate.id !== 'string') return false;
    if (typeof candidate.name !== 'string') return false;
    if (!candidate.targets || typeof candidate.targets !== 'object') return false;
    if (typeof candidate.targets.hours !== 'number') return false;
    if (typeof candidate.targets.days !== 'number') return false;
    if (typeof candidate.startDate !== 'string') return false;
    if (!Array.isArray(candidate.logs)) return false;
    return true;
  }

  function normalizeState(maybe) {
    const base = { challenges: [] };
    if (!maybe || typeof maybe !== 'object') return base;
    const list = Array.isArray(maybe.challenges) ? maybe.challenges : [];
    const cleaned = [];
    for (const ch of list) {
      if (!isValidChallenge(ch)) continue;
      cleaned.push({
        id: String(ch.id),
        name: String(ch.name),
        targets: {
          hours: Number(ch.targets.hours) || 0,
          days: Number(ch.targets.days) || 0,
          topics: typeof ch.targets.topics === 'string' ? ch.targets.topics : '',
          questions: Number(ch.targets.questions || 0) || 0,
        },
        startDate: String(ch.startDate),
        endDate: ch.endDate ? String(ch.endDate) : null,
        logs: Array.isArray(ch.logs)
          ? ch.logs
              .filter((l) => l && typeof l.date === 'string' && typeof l.hours === 'number')
              .map((l) => ({ date: l.date, hours: round1(Number(l.hours) || 0), questions: Number(l.questions || 0) || 0 }))
          : [],
        deleted: Boolean(ch.deleted) || false,
      });
    }
    return { challenges: cleaned };
  }

  function downloadJson(filename, dataObj) {
    const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function wireBackupControls() {
    const exportBtn = byId('export-data');
    const importBtn = byId('import-data');
    const importFile = byId('import-file');
    const resetBtn = byId('reset-data');

    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const data = loadState();
        const ts = new Date();
        const fname = `study-tracker-backup-${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, '0')}-${String(ts.getDate()).padStart(2, '0')}.json`;
        downloadJson(fname, data);
      });
    }

    if (importBtn && importFile) {
      importBtn.addEventListener('click', () => importFile.click());
      importFile.addEventListener('change', () => {
        const file = importFile.files && importFile.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || '{}'));
            const normalized = normalizeState(parsed);
            saveState(normalized);
            alert('Import successful.');
            refreshAll();
          } catch (err) {
            alert('Invalid file. Import failed.');
          } finally {
            importFile.value = '';
          }
        };
        reader.onerror = () => {
          alert('Failed to read file.');
          importFile.value = '';
        };
        reader.readAsText(file);
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (confirm('This will delete all local data. Continue?')) {
          localStorage.removeItem(STORAGE_KEY);
          state = loadState();
          refreshAll();
        }
      });
    }
  }

  // Refresh all UI
  function refreshAll(preferId) {
    // reload state from storage to ensure consistency across tabs
    state = loadState();
    renderActiveSelect(preferId);
    renderMetrics();
    renderAnalytics();
    renderChart();
    renderPerformanceCalendar();
    renderProgressPie();
    renderRecords();
    renderHistory();
    renderEntries();
  }

  // Initial render
  refreshAll();
  wireBackupControls();
})();


