// Çalışma istatistiklerine tek erişim noktası.
// Şu an tarayıcıda (localStorage) saklanıyor: sadece bu cihaz/tarayıcıda görünür.
// Veritabanına geçerken bu üç fonksiyonun API'ye bağlanması yeterli, örneğin:
//   recordPuzzle -> POST /api/stats/puzzles
//   load         -> GET  /api/stats
//   reset        -> DELETE /api/stats
//
// Kelime sonuçları:
//   solved   : yardım almadan doğru buldu
//   helped   : bazı harfleri açarak buldu
//   revealed : kelimeyi tamamen açtı / çözümü gösterdi
//   missed   : bulamadan bulmacayı bıraktı
window.StatsService = (function () {
  const KEY = 'yds-cengel-stats-v1';
  const MAX_PUZZLES = 200;
  const MAX_HISTORY = 10;

  const empty = () => ({ version: 1, words: {}, puzzles: [] });

  function read() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return empty();
      const data = JSON.parse(raw);
      return data && data.version === 1 ? data : empty();
    } catch (e) {
      return empty();
    }
  }

  function write(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      /* depolama kapalıysa sessizce geç */
    }
  }

  /**
   * puzzle: {
   *   section, size, durationMs,
   *   status: 'completed' | 'gaveUp' | 'abandoned',
   *   words: [{ id, en, result, wrong: bool, solveMs: number|null }]
   * }
   */
  async function recordPuzzle(puzzle) {
    const data = read();
    const at = Date.now();
    const counts = { solved: 0, helped: 0, revealed: 0, missed: 0 };
    for (const w of puzzle.words) {
      counts[w.result]++;
      const s = data.words[w.id] || {
        seen: 0, solved: 0, helped: 0, revealed: 0, missed: 0, wrong: 0,
        solveMsTotal: 0, solveCount: 0, lastSeen: 0, history: [],
      };
      s.seen++;
      s[w.result]++;
      if (w.wrong) s.wrong++;
      if (w.result === 'solved' && w.solveMs) { s.solveMsTotal += w.solveMs; s.solveCount++; }
      s.lastSeen = at;
      s.history = [w.result, ...s.history].slice(0, MAX_HISTORY);
      data.words[w.id] = s;
    }
    data.puzzles.unshift({
      at, section: puzzle.section, size: puzzle.size, durationMs: puzzle.durationMs,
      status: puzzle.status, total: puzzle.words.length, ...counts,
    });
    data.puzzles = data.puzzles.slice(0, MAX_PUZZLES);
    write(data);
  }

  async function load() {
    return read();
  }

  async function reset() {
    write(empty());
  }

  return { recordPuzzle, load, reset };
})();
