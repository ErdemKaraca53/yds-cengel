// Çengel bulmaca üretici (gazete tipi): her kelimenin hemen önünde, ızgaranın
// içinde bir ipucu karesi bulunur. Yatay kelimenin ipucu solunda (→),
// dikey kelimenin ipucu üstünde (↓) durur. Bir ipucu karesi en fazla iki ipucu taşır.
// Sadece verilen kelime listesi kullanılır; kelimeler birbirini keserek yerleşir.
(function () {
  const MIN_LEN = 3;

  // "in the wake of" -> "INTHEWAKEOF"
  function toAnswer(en) {
    return en.toUpperCase().replace(/[^A-Z]/g, '');
  }

  // "in the wake of" -> "(2, 3, 4, 2)", "far-right" -> "(3-5)"
  function toPattern(en) {
    const parts = en
      .trim()
      .split(/\s+/)
      .map((w) =>
        w
          .split('-')
          .map((p) => p.replace(/[^A-Za-z]/g, '').length)
          .filter(Boolean)
          .join('-')
      )
      .filter(Boolean);
    return '(' + parts.join(', ') + ')';
  }

  // Kelime/tire sınırlarının cevap içindeki konumları: "in the wake of" -> [2, 5, 9]
  function toBreaks(en) {
    const out = [];
    let n = 0;
    for (const ch of en) {
      if (/[A-Za-z]/.test(ch)) n++;
      else if (n > 0 && out[out.length - 1] !== n) out.push(n);
    }
    return out.filter((b) => b < n);
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const key = (r, c) => r + ',' + c;

  function buildOnce(pool, target, maxSize) {
    const cells = new Map(); // harf kareleri: "r,c" -> { ch, across, down }
    const clues = new Map(); // ipucu kareleri: "r,c" -> { across: bool, down: bool }
    const placed = [];
    let minR = 0, maxR = 0, minC = 0, maxC = 0;

    const get = (r, c) => cells.get(key(r, c));

    function evaluate(ans, r, c, across) {
      const dr = across ? 0 : 1, dc = across ? 1 : 0;
      const len = ans.length;
      const cr = r - dr, cc = c - dc; // ipucu karesi
      if (get(cr, cc) || get(r + dr * len, c + dc * len)) return null;
      const clue = clues.get(key(cr, cc));
      if (clue && (across ? clue.across : clue.down)) return null;

      let cross = 0;
      for (let i = 0; i < len; i++) {
        const rr = r + dr * i, cc2 = c + dc * i;
        if (clues.has(key(rr, cc2))) return null;
        const cell = get(rr, cc2);
        if (cell) {
          if (cell.ch !== ans[i]) return null;
          if (across ? cell.across : cell.down) return null;
          cross++;
        } else if (get(rr - dc, cc2 - dr) || get(rr + dc, cc2 + dr)) {
          return null; // paralel kelimeler yapışmasın
        }
      }
      if (cross === 0 || cross === len) return null;

      const nMinR = Math.min(minR, cr), nMaxR = Math.max(maxR, r + dr * (len - 1));
      const nMinC = Math.min(minC, cc), nMaxC = Math.max(maxC, c + dc * (len - 1));
      if (nMaxR - nMinR + 1 > maxSize || nMaxC - nMinC + 1 > maxSize) return null;
      const area = (nMaxR - nMinR + 1) * (nMaxC - nMinC + 1);
      // Mevcut ipucu karesini paylaşmak ızgarayı sıklaştırır
      return cross * 100 + (clue ? 40 : 0) - area * 1.5 + Math.random() * 10;
    }

    function place(entry, r, c, across) {
      const ans = entry.answer;
      const dr = across ? 0 : 1, dc = across ? 1 : 0;
      for (let i = 0; i < ans.length; i++) {
        const k = key(r + dr * i, c + dc * i);
        const cell = cells.get(k) || { ch: ans[i], across: false, down: false };
        if (across) cell.across = true; else cell.down = true;
        cells.set(k, cell);
      }
      const ck = key(r - dr, c - dc);
      const clue = clues.get(ck) || { across: false, down: false };
      if (across) clue.across = true; else clue.down = true;
      clues.set(ck, clue);

      minR = Math.min(minR, r - dr); maxR = Math.max(maxR, r + dr * (ans.length - 1));
      minC = Math.min(minC, c - dc); maxC = Math.max(maxC, c + dc * (ans.length - 1));
      placed.push({ entry, row: r, col: c, across });
    }

    function bestSpot(entry) {
      const ans = entry.answer;
      let best = null;
      for (const [k, cell] of cells) {
        const [r, c] = k.split(',').map(Number);
        for (let i = 0; i < ans.length; i++) {
          if (ans[i] !== cell.ch) continue;
          for (const across of [true, false]) {
            const sr = across ? r : r - i, sc = across ? c - i : c;
            const s = evaluate(ans, sr, sc, across);
            if (s !== null && (!best || s > best.s)) best = { s, r: sr, c: sc, across };
          }
        }
      }
      return best;
    }

    place(pool[0], 0, 1, true);
    let remaining = pool.slice(1);

    for (let pass = 0; pass < 3 && placed.length < target; pass++) {
      const skipped = [];
      for (const entry of remaining) {
        if (placed.length >= target) break;
        const spot = bestSpot(entry);
        if (spot) place(entry, spot.r, spot.c, spot.across);
        else skipped.push(entry);
      }
      remaining = skipped;
    }

    const rows = maxR - minR + 1, cols = maxC - minC + 1;
    return { placed, minR, minC, rows, cols, letters: cells.size, clueCells: clues.size, area: rows * cols };
  }

  // Çok kelime + dolu (az boş kare) ızgara tercih edilir
  function score(l) {
    const used = l.letters + l.clueCells;
    return l.placed.length * 1000 + (used / l.area) * 400 - l.area;
  }

  /**
   * words: [{ id, en, tr, section, note }]
   * opts.target: hedef kelime sayısı, opts.maxSize: ızgara sınırı (ipucu kareleri dahil)
   * opts.priority: Set(word.id) — mutlaka yerleştirilmeye çalışılacak kelimeler
   * Dönüş: null ya da {
   *   rows, cols, grid[r][c]: harf | null,
   *   clueCells: [{ row, col, clues: [{ idx, kind: 'R' | 'D' }] }],
   *   words: [{ row, col, across, kind, clueRow, clueCol, answer, pattern, breaks, clue, word }]
   * }
   */
  function generate(words, opts = {}) {
    const target = opts.target || 8;
    const maxSize = opts.maxSize || 10;
    const attempts = opts.attempts || 120;

    const seen = new Set();
    const entries = [];
    for (const w of words) {
      const answer = toAnswer(w.en);
      // ipucu karesi için 1 kare pay bırak
      if (answer.length < MIN_LEN || answer.length > maxSize - 1 || seen.has(answer)) continue;
      seen.add(answer);
      entries.push({ word: w, answer, pattern: toPattern(w.en), breaks: toBreaks(w.en) });
    }
    if (entries.length === 0) return null;
    const goal = Math.min(target, entries.length);

    // Öncelikli kelimeler havuzun başına alınır ve puanda ağır basar
    const prio = opts.priority && opts.priority.size ? opts.priority : null;
    const isPrio = (e) => (prio && prio.has(e.word.id) ? 1 : 0);
    const prioTotal = entries.filter(isPrio).length;
    const total = (l) => score(l) + l.placed.filter((p) => isPrio(p.entry)).length * 1500;

    let best = null;
    for (let a = 0; a < attempts; a++) {
      const pool = shuffle(entries.slice());
      if (prio) pool.sort((x, y) => isPrio(y) - isPrio(x));
      const layout = buildOnce(pool, goal, maxSize);
      if (!best || total(layout) > total(best)) best = layout;
      const fill = (best.letters + best.clueCells) / best.area;
      const prioOk = !prio || best.placed.filter((p) => isPrio(p.entry)).length >= Math.min(prioTotal, goal);
      if (a >= 30 && prioOk && best.placed.length >= goal && fill >= 0.55) break;
    }

    const grid = Array.from({ length: best.rows }, () => Array(best.cols).fill(null));
    const clueMap = new Map();
    const items = best.placed.map((p, idx) => {
      const row = p.row - best.minR, col = p.col - best.minC;
      for (let i = 0; i < p.entry.answer.length; i++) {
        grid[row + (p.across ? 0 : i)][col + (p.across ? i : 0)] = p.entry.answer[i];
      }
      const clueRow = row - (p.across ? 0 : 1), clueCol = col - (p.across ? 1 : 0);
      const kind = p.across ? 'R' : 'D';
      const k = key(clueRow, clueCol);
      const cc = clueMap.get(k) || { row: clueRow, col: clueCol, clues: [] };
      cc.clues.push({ idx, kind });
      cc.clues.sort((a, b) => (a.kind === 'R' ? 0 : 1) - (b.kind === 'R' ? 0 : 1));
      clueMap.set(k, cc);
      return {
        row, col, across: p.across, kind, clueRow, clueCol,
        answer: p.entry.answer, pattern: p.entry.pattern, breaks: p.entry.breaks,
        clue: p.entry.word.tr, word: p.entry.word,
      };
    });

    return { rows: best.rows, cols: best.cols, grid, clueCells: [...clueMap.values()], words: items };
  }

  // Kelime bu ızgara sınırına sığar mı (ipucu karesi için 1 kare pay)?
  function fits(w, maxSize) {
    const n = toAnswer(w.en).length;
    return n >= MIN_LEN && n <= maxSize - 1;
  }

  window.CrosswordGenerator = { generate, toAnswer, toPattern, fits };
})();
