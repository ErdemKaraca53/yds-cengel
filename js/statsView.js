// Analiz ekranı: hangi kelimeleri kendi buldu, hangilerinde yardım aldı,
// bölümlere göre ilerleme, en çok zorlanılan kelimeler ve bulmaca geçmişi.
window.StatsView = (function () {
  const RESULT = {
    solved: { label: 'Kendi buldu', cls: 'r-solved' },
    helped: { label: 'Harf açarak buldu', cls: 'r-helped' },
    revealed: { label: 'Kelime açıldı', cls: 'r-revealed' },
    missed: { label: 'Bulamadı', cls: 'r-missed' },
  };
  const STATUS = {
    learned: { label: 'Öğrenildi', cls: 's-learned', hint: 'En az 2 kez yardımsız buldu, son denemede de buldu' },
    learning: { label: 'Çalışılıyor', cls: 's-learning', hint: 'Görüldü ama henüz oturmadı' },
    hard: { label: 'Zorlanıyor', cls: 's-hard', hint: 'Son denemede açıldı/bulunamadı ya da denemelerin yarısında açıldı/bulunamadı' },
    unseen: { label: 'Görülmedi', cls: 's-unseen', hint: 'Henüz hiçbir bulmacada çıkmadı' },
  };
  const STATUS_ORDER = ['learned', 'learning', 'hard', 'unseen'];
  const PUZZLE_STATUS = { completed: 'Tamamlandı', gaveUp: 'Çözüm gösterildi', abandoned: 'Yarım bırakıldı' };

  const ui = { status: 'all', section: 'all', q: '', sort: 'difficulty', dir: -1 };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

  function fmtDuration(ms) {
    if (!ms) return '—';
    const s = Math.round(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h) return `${h} sa ${m} dk`;
    if (m) return `${m} dk ${sec} sn`;
    return `${sec} sn`;
  }
  const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtDate = (t) => (t ? dateFmt.format(new Date(t)) : '—');

  function classify(s) {
    if (!s || !s.seen) return 'unseen';
    const last = s.history[0];
    if (s.solved >= 2 && last === 'solved' && s.solved / s.seen >= 0.6) return 'learned';
    if (last === 'revealed' || last === 'missed' || (s.revealed + s.missed) / s.seen >= 0.5) return 'hard';
    return 'learning';
  }

  // Zorluk puanı: yardım/açma/bulamama/yanlış oranı (0 = hiç zorlanmadı)
  function difficulty(s) {
    if (!s || !s.seen) return -1;
    return (s.helped * 1 + s.revealed * 2 + s.missed * 2 + s.wrong * 0.5) / s.seen;
  }

  async function render(root) {
    const [words, data] = await Promise.all([WordService.getWords(), StatsService.load()]);
    const rows = words.map((w) => {
      const s = data.words[w.id] || null;
      return { w, s, status: classify(s), diff: difficulty(s) };
    });

    if (!data.puzzles.length) {
      root.innerHTML = `
        <div class="stats-empty">
          <h2>Henüz analiz edilecek bir şey yok</h2>
          <p>Bir bulmaca çözdüğünde ya da yarım bıraktığında, listendeki her kelime için
          kendi bulup bulmadığın, yardım alıp almadığın burada görünecek.</p>
          <button class="btn btn-primary" type="button" data-go="puzzle">Bulmacaya dön</button>
        </div>`;
      root.querySelector('[data-go]').addEventListener('click', () => App.showView('puzzle'));
      return;
    }

    root.innerHTML = `
      <section class="stats-block">
        <div class="stats-head">
          <h2>Genel durum</h2>
          <span class="muted">Bu tarayıcıda kaydedilen çalışmalar</span>
        </div>
        <div class="tiles">${tiles(rows, data)}</div>
      </section>

      <section class="stats-block">
        <div class="stats-head"><h2>Bölümlere göre ilerleme</h2></div>
        ${legend(STATUS_ORDER.map((k) => STATUS[k]))}
        <div class="sec-bars">${sectionBars(rows)}</div>
      </section>

      <section class="stats-block">
        <div class="stats-head">
          <h2>En çok zorlandığın kelimeler</h2>
          <button class="btn btn-primary" type="button" id="practiceHard">Bu kelimelerle bulmaca çöz</button>
        </div>
        <ol class="hard-list" id="hardList"></ol>
      </section>

      <section class="stats-block">
        <div class="stats-head"><h2>Tüm kelimeler</h2></div>
        <div class="table-tools">
          <div class="chips" id="statusChips"></div>
          <div class="table-filters">
            <select id="secFilter" aria-label="Bölüm"></select>
            <input id="wordSearch" type="search" placeholder="Kelime ara" aria-label="Kelime ara">
          </div>
        </div>
        ${legend(Object.values(RESULT), 'Son denemeler:')}
        <div class="table-wrap"><table class="word-table" id="wordTable"></table></div>
      </section>

      <section class="stats-block">
        <div class="stats-head"><h2>Son bulmacalar</h2></div>
        <ul class="history" id="history"></ul>
      </section>

      <div class="stats-foot">
        <button class="btn btn-ghost danger" type="button" id="resetStats">İstatistikleri sıfırla</button>
      </div>`;

    renderHard(root, rows);
    renderTableTools(root, rows);
    renderTable(root, rows);
    renderHistory(root, data);

    root.querySelector('#resetStats').addEventListener('click', async () => {
      if (!confirm('Tüm çalışma istatistikleri silinsin mi? Bu geri alınamaz.')) return;
      await StatsService.reset();
      render(root);
    });
  }

  function tiles(rows, data) {
    const total = rows.length;
    const seen = rows.filter((r) => r.s).length;
    const learned = rows.filter((r) => r.status === 'learned').length;
    let apps = 0, solved = 0, helped = 0, revealed = 0, missed = 0, solveMs = 0, solveN = 0;
    for (const r of rows) {
      if (!r.s) continue;
      apps += r.s.seen; solved += r.s.solved; helped += r.s.helped;
      revealed += r.s.revealed; missed += r.s.missed;
      solveMs += r.s.solveMsTotal; solveN += r.s.solveCount;
    }
    const p = data.puzzles;
    const completed = p.filter((x) => x.status === 'completed').length;
    const gaveUp = p.filter((x) => x.status === 'gaveUp').length;
    const abandoned = p.filter((x) => x.status === 'abandoned').length;
    const totalMs = p.reduce((a, x) => a + (x.durationMs || 0), 0);

    const tile = (label, value, sub, meter) => `
      <div class="tile">
        <div class="tile-label">${label}</div>
        <div class="tile-value">${value}</div>
        ${meter != null ? `<div class="meter"><span style="width:${meter}%"></span></div>` : ''}
        <div class="tile-sub">${sub}</div>
      </div>`;

    return [
      tile('Listeden görülen', `${seen}<small>/${total}</small>`, `Kelimelerin %${pct(seen, total)}'i en az bir bulmacada çıktı`, pct(seen, total)),
      tile('Öğrenilen', `${learned}<small>/${total}</small>`, STATUS.learned.hint, pct(learned, total)),
      tile('Kendi bulduğun', `%${pct(solved, apps)}`, `${apps} kelime denemesinin ${solved}'inde yardım almadan`, null),
      tile('Yardım aldığın', `%${pct(helped + revealed, apps)}`, `${helped} kez harf açarak, ${revealed} kez kelimeyi açarak · ${missed} kez bulamadın`, null),
      tile('Bulmaca', `${completed}<small>/${p.length}</small>`, `${completed} tamamlandı · ${gaveUp} çözüm gösterildi · ${abandoned} yarım`, null),
      tile('Süre', fmtDuration(totalMs), `Bulmaca başına ort. ${fmtDuration(totalMs / p.length)} · yardımsız bir kelimeyi ort. ${fmtDuration(solveN ? solveMs / solveN : 0)}'de buldun`, null),
    ].join('');
  }

  function legend(items, title) {
    return `<div class="legend">${title ? `<span class="legend-title">${title}</span>` : ''}${items
      .map((i) => `<span class="legend-item"><i class="sw ${i.cls}"></i>${i.label}</span>`).join('')}</div>`;
  }

  function sectionBars(rows) {
    const groups = [['Tümü', rows]];
    const names = [...new Set(rows.map((r) => r.w.section))];
    for (const n of names) groups.push([n, rows.filter((r) => r.w.section === n)]);
    return groups.map(([name, list]) => {
      const n = list.length;
      const segs = STATUS_ORDER.map((k) => {
        const c = list.filter((r) => r.status === k).length;
        if (!c) return '';
        return `<span class="seg ${STATUS[k].cls}" style="flex-grow:${c}"
          title="${esc(name)} · ${STATUS[k].label}: ${c} kelime (%${pct(c, n)})"></span>`;
      }).join('');
      const learned = list.filter((r) => r.status === 'learned').length;
      const seen = list.filter((r) => r.s).length;
      return `
        <div class="sec-row">
          <div class="sec-name">${esc(name)}</div>
          <div class="stack" role="img" aria-label="${esc(name)}: ${learned} öğrenildi, ${seen} görüldü, toplam ${n}">${segs}</div>
          <div class="sec-num"><b>${learned}</b>/${n} öğrenildi · ${seen} görüldü</div>
        </div>`;
    }).join('');
  }

  function renderHard(root, rows) {
    const hard = rows.filter((r) => r.diff > 0).sort((a, b) => b.diff - a.diff || b.s.seen - a.s.seen).slice(0, 10);
    const list = root.querySelector('#hardList');
    const btn = root.querySelector('#practiceHard');
    if (!hard.length) {
      list.outerHTML = '<p class="muted">Şimdilik zorlandığın bir kelime yok. Yardım aldığın ya da bulamadığın kelimeler burada listelenecek.</p>';
      btn.hidden = true;
      return;
    }
    list.innerHTML = hard.map((r) => {
      const s = r.s;
      const parts = [];
      if (s.helped) parts.push(`${s.helped} kez harf açtın`);
      if (s.revealed) parts.push(`${s.revealed} kez kelime açıldı`);
      if (s.missed) parts.push(`${s.missed} kez bulamadın`);
      if (s.wrong) parts.push(`${s.wrong} kez yanlış yazdın`);
      return `
        <li>
          <div class="hl-main"><b>${esc(r.w.en)}</b> <span class="muted">${esc(r.w.tr)}</span></div>
          <div class="hl-sub">${s.seen} kez çıktı · ${parts.join(' · ')}</div>
          ${dots(s.history)}
        </li>`;
    }).join('');
    if (hard.length < 3) {
      btn.disabled = true;
      btn.title = 'Bulmaca için en az 3 kelime gerekiyor';
    }
    btn.addEventListener('click', () => App.startWithWords(hard.map((r) => r.w.id), 'Zorlandıklarım'));
  }

  function dots(history) {
    if (!history || !history.length) return '<span class="muted">—</span>';
    // en eski solda, en yeni sağda
    return `<span class="dots">${[...history].reverse().map((h) =>
      `<i class="dot ${RESULT[h].cls}" title="${RESULT[h].label}"></i>`).join('')}</span>`;
  }

  function renderTableTools(root, rows) {
    const chips = root.querySelector('#statusChips');
    const opts = [['all', 'Tümü', rows.length], ...STATUS_ORDER.map((k) =>
      [k, STATUS[k].label, rows.filter((r) => r.status === k).length])];
    chips.innerHTML = opts.map(([k, label, n]) =>
      `<button type="button" class="chip" role="radio" aria-checked="${ui.status === k}" data-k="${k}"
        ${k !== 'all' ? `title="${esc(STATUS[k].hint)}"` : ''}>${label}<small>${n}</small></button>`).join('');
    chips.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      ui.status = b.dataset.k;
      chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      renderTable(root, rows);
    }));

    const sel = root.querySelector('#secFilter');
    const names = [...new Set(rows.map((r) => r.w.section))];
    sel.innerHTML = `<option value="all">Tüm bölümler</option>` +
      names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    sel.value = ui.section;
    sel.addEventListener('change', () => { ui.section = sel.value; renderTable(root, rows); });

    const q = root.querySelector('#wordSearch');
    q.value = ui.q;
    q.addEventListener('input', () => { ui.q = q.value; renderTable(root, rows); });
  }

  const COLUMNS = [
    { key: 'word', label: 'Kelime', get: (r) => r.w.en.toLowerCase() },
    { key: 'section', label: 'Bölüm', get: (r) => r.w.section },
    { key: 'seen', label: 'Çıktı', num: true, get: (r) => r.s?.seen ?? 0 },
    { key: 'solved', label: 'Kendi', num: true, get: (r) => r.s?.solved ?? 0 },
    { key: 'helped', label: 'Harf açtı', num: true, get: (r) => r.s?.helped ?? 0 },
    { key: 'revealed', label: 'Açıldı', num: true, get: (r) => r.s?.revealed ?? 0 },
    { key: 'missed', label: 'Bulamadı', num: true, get: (r) => r.s?.missed ?? 0 },
    { key: 'wrong', label: 'Yanlış', num: true, get: (r) => r.s?.wrong ?? 0 },
    { key: 'time', label: 'Ort. süre', num: true, get: (r) => (r.s?.solveCount ? r.s.solveMsTotal / r.s.solveCount : -1) },
    { key: 'last', label: 'Son', num: true, get: (r) => r.s?.lastSeen ?? 0 },
    { key: 'history', label: 'Son denemeler', sortable: false },
    { key: 'difficulty', label: 'Durum', get: (r) => r.diff },
  ];

  function renderTable(root, rows) {
    const q = ui.q.trim().toLocaleLowerCase('tr');
    let list = rows.filter((r) =>
      (ui.status === 'all' || r.status === ui.status) &&
      (ui.section === 'all' || r.w.section === ui.section) &&
      (!q || r.w.en.toLowerCase().includes(q) || r.w.tr.toLocaleLowerCase('tr').includes(q)));
    const col = COLUMNS.find((c) => c.key === ui.sort);
    list = list.sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      return (x < y ? -1 : x > y ? 1 : 0) * ui.dir || a.w.en.localeCompare(b.w.en);
    });

    const table = root.querySelector('#wordTable');
    const head = COLUMNS.map((c) => {
      const sorted = ui.sort === c.key;
      const arrow = sorted ? (ui.dir > 0 ? ' ▲' : ' ▼') : '';
      return c.sortable === false
        ? `<th>${c.label}</th>`
        : `<th class="${c.num ? 'num' : ''}"><button type="button" data-sort="${c.key}" aria-sort="${sorted ? (ui.dir > 0 ? 'ascending' : 'descending') : 'none'}">${c.label}${arrow}</button></th>`;
    }).join('');
    const body = list.length ? list.map((r) => {
      const s = r.s;
      const n = (v) => (s ? v : '—');
      const st = STATUS[r.status];
      return `<tr>
        <td class="w"><b>${esc(r.w.en)}</b><span>${esc(r.w.tr)}</span></td>
        <td>${esc(r.w.section)}</td>
        <td class="num">${n(s?.seen)}</td>
        <td class="num">${n(s?.solved)}</td>
        <td class="num">${n(s?.helped)}</td>
        <td class="num">${n(s?.revealed)}</td>
        <td class="num">${n(s?.missed)}</td>
        <td class="num">${n(s?.wrong)}</td>
        <td class="num">${s?.solveCount ? fmtDuration(s.solveMsTotal / s.solveCount) : '—'}</td>
        <td class="num nowrap">${s ? fmtDate(s.lastSeen) : '—'}</td>
        <td>${s ? dots(s.history) : '<span class="muted">—</span>'}</td>
        <td><span class="badge ${st.cls}" title="${esc(st.hint)}">${st.label}</span></td>
      </tr>`;
    }).join('') : `<tr><td colspan="${COLUMNS.length}" class="muted empty-row">Bu filtreye uyan kelime yok.</td></tr>`;
    table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
    table.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.sort;
      if (ui.sort === k) ui.dir = -ui.dir;
      else { ui.sort = k; ui.dir = k === 'word' || k === 'section' ? 1 : -1; }
      renderTable(root, rows);
    }));
  }

  function renderHistory(root, data) {
    const el = root.querySelector('#history');
    el.innerHTML = data.puzzles.slice(0, 15).map((p) => {
      const segs = ['solved', 'helped', 'revealed', 'missed'].map((k) => p[k]
        ? `<span class="seg ${RESULT[k].cls}" style="flex-grow:${p[k]}" title="${RESULT[k].label}: ${p[k]}"></span>` : '').join('');
      return `<li>
        <div class="h-top">
          <span class="h-date">${fmtDate(p.at)}</span>
          <span class="h-sec">${esc(p.section)} · ${esc(p.size)}</span>
          <span class="h-status st-${p.status}">${PUZZLE_STATUS[p.status]}</span>
          <span class="h-time">${fmtDuration(p.durationMs)}</span>
        </div>
        <div class="stack small" role="img" aria-label="${p.solved} kendi buldu, ${p.helped} harf açtı, ${p.revealed} açıldı, ${p.missed} bulamadı">${segs}</div>
        <div class="h-counts">${p.solved} kendi buldu · ${p.helped} harf açtı · ${p.revealed} açıldı · ${p.missed} bulamadı</div>
      </li>`;
    }).join('');
  }

  return { render };
})();
