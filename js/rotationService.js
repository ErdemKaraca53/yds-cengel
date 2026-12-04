// Kelime turu: bir kelime bulmacada çıktıktan sonra, seçili listedeki tüm
// kelimeler bir kez çıkmadan tekrar gelmez. Bir önceki bulmacanın kelimeleri
// hemen sonraki bulmacada hiçbir durumda çıkmaz.
//
// Şu an tarayıcıda (localStorage) tutuluyor. Veritabanına geçince kullanıcı bazlı
// bir tabloya taşınabilir (load/save fonksiyonlarını API'ye bağlamak yeterli).
window.RotationService = (function () {
  const KEY = 'yds-cengel-rotation-v1';

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && Array.isArray(d.used) && Array.isArray(d.last)) {
        return { used: new Set(d.used), last: new Set(d.last) };
      }
    } catch (e) { /* bozuk ya da kapalı depolama */ }
    return { used: new Set(), last: new Set() };
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ used: [...state.used], last: [...state.last] }));
    } catch (e) { /* depolama kapalıysa sessizce geç */ }
  }

  /**
   * Havuzdan bulmaca kur.
   * pool: o anki bölümün ızgaraya sığabilen kelimeleri; build(words, priorityIds, target) -> puzzle | null
   * Dönüş: { puzzle, roundSeen, roundTotal, newRound }
   */
  function pick(pool, build, minWords, perPuzzle) {
    // Küçük listeler (ör. 9 kelime) 7+2 gibi dengesiz değil, 5+4 gibi bölünsün
    const half = Math.ceil(pool.length / 2);
    const target = pool.length < 2 * perPuzzle ? half : perPuzzle;
    const enough = Math.min(minWords, Math.floor(pool.length / 2));
    const st = load();
    const prevLast = new Set(st.last);
    const poolIds = new Set(pool.map((w) => w.id));
    const fresh = pool.filter((w) => !st.used.has(w.id) && !st.last.has(w.id));
    let puzzle = null;
    let newRound = false;

    // 1) Önce bu turda henüz çıkmamış kelimelerle dene
    if (fresh.length) {
      const p = build(fresh, null, target);
      if (p && p.words.length >= Math.max(1, enough)) puzzle = p;
    }

    // 2) Kalan kelimeler yetmiyorsa yeni tur: son bulmacanın kelimeleri hariç
    //    tüm havuz, turdan kalanlar öncelikli
    if (!puzzle) {
      newRound = true;
      const leftovers = new Set(fresh.map((w) => w.id));
      let candidates = pool.filter((w) => !st.last.has(w.id));
      // Havuz, önceki bulmacayı dışarıda bırakınca bulmaca kuramayacak kadar küçükse
      // (ör. 2'den az kelime) tekrar kaçınılmaz: bu durumda tüm havuz kullanılır.
      if (candidates.length < 2) candidates = pool;
      puzzle = build(candidates, leftovers, target);
      // Son çare: önceki bulmacayı dışlayınca kurulamıyorsa tüm havuzla dene
      if (!puzzle && candidates !== pool) puzzle = build(pool, leftovers, target);
      if (puzzle) {
        // Yeni tur bu bulmacayla başlar: içindeki tüm kelimeler (turdan kalanlar dahil)
        // bu turda çıkmış sayılır, tur bitene kadar tekrar gelmez.
        for (const id of poolIds) st.used.delete(id);
        for (const w of puzzle.words) st.used.add(w.word.id);
      }
    } else {
      for (const w of puzzle.words) st.used.add(w.word.id);
    }

    if (puzzle) {
      st.last = new Set(puzzle.words.map((w) => w.word.id));
      save(st);
    }
    const roundSeen = pool.filter((w) => st.used.has(w.id)).length;
    // Havuz tek bulmacaya sığacak kadar küçükse tekrar kaçınılmazdır
    const forcedRepeat = !!puzzle && puzzle.words.some((w) => prevLast.has(w.word.id));
    return { puzzle, roundSeen, roundTotal: pool.length, newRound, forcedRepeat };
  }

  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) { /* yok say */ }
  }

  return { pick, reset };
})();
