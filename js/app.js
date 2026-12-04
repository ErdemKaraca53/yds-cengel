(function () {
  // Her bulmacada hedeflenen kelime sayısı ve ızgara sınırı (ipucu kareleri dahil).
  // 8 kelime / en fazla 10x10: ipuçları kutuların içinde okunabilir kalıyor ve
  // bu boyutta 8 kelime neredeyse her seferinde sığıyor.
  const WORDS_PER_PUZZLE = 8;
  const MAX_GRID = 10;        // normal ızgara sınırı
  const MAX_GRID_LONG = 17;   // uzun kelimeler (16 harfe kadar) gelince büyüyebilir
  // Turdan kalan kelimeler bu sayıdan az bulmaca kurabiliyorsa yeni tur başlar
  const MIN_WORDS = 5;

  const $ = (id) => document.getElementById(id);
  const boardEl = $('board');
  const input = $('hiddenInput');
  const statusEl = $('status');
  const timerEl = $('timer');
  const dialog = $('resultDialog');

  let allWords = [];
  let section = 'Tümü';
  let puzzle = null;
  let entries = [];          // kullanıcının harfleri [r][c]
  let cellEls = [];          // kare elemanları [r][c]
  let cellWords = [];        // [r][c] -> { across: idx, down: idx }
  let clueEls = [];          // kelime idx -> ipucu elemanı
  let revealed = new Set();  // "r,c"
  let doneWords = new Set(); // doğru tamamlanmış kelime idx'leri
  let customPool = null;     // analiz ekranından gelen özel liste: { label, ids }

  // Analiz için bulmaca boyunca tutulanlar
  let puzzleWrong = new Set();    // "Kontrol et"te yanlış harfi çıkan kelimeler
  let solveTimes = {};            // kelime idx -> yardımsız doğru bulunma süresi (ms)
  let doneBeforeGiveUp = null;    // "Çözümü göster"den önce bulunmuş kelimeler
  let touched = false;            // kullanıcı bu bulmacada bir şey yaptı mı
  let recorded = false;           // bu bulmacanın sonucu kaydedildi mi
  let cur = { r: 0, c: 0, across: true };
  let solved = false;
  let startTime = 0;
  let timerId = null;

  // ---------- Kurulum ----------
  async function init() {
    allWords = await WordService.getWords();
    renderChips();
    newPuzzle();

    $('newBtn').addEventListener('click', newPuzzle);
    $('checkBtn').addEventListener('click', checkAll);
    $('revealLetterBtn').addEventListener('click', revealLetter);
    $('revealWordBtn').addEventListener('click', revealWord);
    $('revealAllBtn').addEventListener('click', () => {
      if (solved || confirm('Tüm çözüm gösterilsin mi?')) revealAll();
    });
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'new') newPuzzle();
      if (dialog.returnValue === 'stats') showView('stats');
    });

    input.addEventListener('input', onInput);
    input.addEventListener('compositionend', () => setTimeout(resetInput, 0));
    input.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', sizeBoard);
    boardEl.addEventListener('animationend', (e) => e.target.classList.remove('pop'));

    // Yarım bırakılan bulmaca da analize girsin
    window.addEventListener('pagehide', () => recordCurrent('abandoned'));
    document.querySelectorAll('[data-view]').forEach((b) =>
      b.addEventListener('click', () => showView(b.dataset.view)));
    window.addEventListener('hashchange', () => showView(location.hash === '#analiz' ? 'stats' : 'puzzle', false));
    if (location.hash === '#analiz') showView('stats', false);
  }

  // ---------- Görünümler (Bulmaca / Analiz) ----------
  function showView(name, setHash = true) {
    const stats = name === 'stats';
    $('puzzleView').hidden = stats;
    $('statsView').hidden = !stats;
    document.querySelectorAll('[data-view]').forEach((b) =>
      b.setAttribute('aria-selected', String(b.dataset.view === name)));
    if (setHash) history.replaceState(null, '', stats ? '#analiz' : location.pathname + location.search);
    if (stats) StatsView.render($('statsView'));
    else sizeBoard();
    window.scrollTo(0, 0);
  }

  // Analiz ekranından: belirli kelimelerle bulmaca başlat
  function startWithWords(ids, label) {
    customPool = { label, ids: new Set(ids) };
    section = label;
    renderChips();
    showView('puzzle');
    newPuzzle();
  }

  function renderChips() {
    const counts = { 'Tümü': allWords.length };
    for (const w of allWords) counts[w.section] = (counts[w.section] || 0) + 1;
    const names = ['Tümü', ...Object.keys(counts).filter((k) => k !== 'Tümü')];
    if (customPool) {
      counts[customPool.label] = customPool.ids.size;
      names.push(customPool.label);
    }
    const box = $('sectionChips');
    box.innerHTML = '';
    for (const name of names) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(name === section));
      b.innerHTML = `${name}<small>${counts[name]}</small>`;
      b.addEventListener('click', () => {
        section = name;
        renderChips();
        newPuzzle();
      });
      box.appendChild(b);
    }
  }

  function newPuzzle() {
    recordCurrent('abandoned');
    const pool = customPool && section === customPool.label
      ? allWords.filter((w) => customPool.ids.has(w.id))
      : section === 'Tümü' ? allWords : allWords.filter((w) => w.section === section);
    // Tur: çıkan kelimeler, listedeki tüm kelimeler çıkmadan tekrar gelmez
    // Izgaraya sığmayacak kadar uzun kelimeler tura dahil edilmez
    const playable = pool.filter((w) => CrosswordGenerator.fits(w, MAX_GRID_LONG));
    const round = RotationService.pick(playable, buildPuzzle, MIN_WORDS, WORDS_PER_PUZZLE);
    puzzle = round.puzzle;
    if (!puzzle) {
      boardEl.innerHTML = '';
      stopTimer();
      $('clueBarNum').textContent = '';
      $('clueBarText').textContent = '';
      setStatus('Bu bölümde bulmaca için yeterli kelime yok.', 'bad');
      return;
    }
    solved = false;
    revealed = new Set();
    doneWords = new Set();
    puzzleWrong = new Set();
    solveTimes = {};
    doneBeforeGiveUp = null;
    touched = false;
    recorded = false;
    entries = puzzle.grid.map((row) => row.map(() => ''));
    cellWords = puzzle.grid.map((row) => row.map(() => ({ across: -1, down: -1 })));
    puzzle.words.forEach((w, i) => {
      for (const [r, c] of cellsOf(w)) cellWords[r][c][w.across ? 'across' : 'down'] = i;
    });
    renderBoard();
    const first = orderedWords()[0];
    cur = { r: first.row, c: first.col, across: first.across };
    setStatus(`${puzzle.words.length} kelime · bu turda ${round.roundSeen}/${round.roundTotal} kelime çıktı` +
      (round.forcedRepeat ? ' · bu bölümde kelime az, tekrar kaçınılmaz'
        : round.newRound ? ' · liste bitti, yeni tur başladı' : ''));
    highlight();
    startTimer();
  }

  // ---------- Çizim ----------
  // İpucu karesine sığsın diye anlamın ilk parçası: "olası, gelecekteki, aday" -> "olası"
  function shortClue(tr) {
    let depth = 0;
    for (let i = 0; i < tr.length; i++) {
      const ch = tr[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if ((ch === ',' || ch === ';' || ch === '/') && depth === 0) return tr.slice(0, i).trim();
    }
    return tr.trim();
  }

  function renderBoard() {
    boardEl.classList.remove('solved');
    boardEl.innerHTML = '';
    boardEl.style.setProperty('--cols', puzzle.cols);
    const clueAt = {};
    for (const cc of puzzle.clueCells) clueAt[cc.row + ',' + cc.col] = cc;
    clueEls = [];

    cellEls = puzzle.grid.map((row, r) =>
      row.map((ch, c) => {
        const el = document.createElement('div');
        el.className = 'cell';
        const cc = clueAt[r + ',' + c];
        if (ch) {
          el.classList.add('letter');
          el.setAttribute('role', 'gridcell');
          // Çok kelimeli cevaplarda kelime sınırını kalın çizgiyle göster
          for (const dir of ['across', 'down']) {
            const idx = cellWords[r][c][dir];
            if (idx < 0) continue;
            const w = puzzle.words[idx];
            const pos = dir === 'across' ? c - w.col + 1 : r - w.row + 1;
            if (w.breaks.includes(pos)) el.classList.add(dir === 'across' ? 'brk-r' : 'brk-b');
          }
          el.appendChild(document.createElement('b'));
          el.addEventListener('click', () => onCellClick(r, c));
        } else if (cc) {
          el.classList.add('clue');
          if (cc.clues.length === 2) el.classList.add('split');
          for (const { idx, kind } of cc.clues) {
            const w = puzzle.words[idx];
            const part = document.createElement('div');
            part.className = 'clue-part to-' + kind.toLowerCase();
            const txt = document.createElement('span');
            txt.className = 'clue-txt';
            const multi = w.breaks.length > 0;
            txt.textContent = shortClue(w.clue) + (multi ? ' ' + w.pattern : '');
            part.title = w.clue + ' ' + w.pattern;
            part.appendChild(txt);
            const arrow = document.createElement('i');
            arrow.className = 'arrow';
            arrow.setAttribute('aria-hidden', 'true');
            part.appendChild(arrow);
            part.addEventListener('click', () => selectWord(idx));
            el.appendChild(part);
            clueEls[idx] = part;
          }
        } else {
          el.classList.add('empty');
        }
        boardEl.appendChild(el);
        return el;
      })
    );
    sizeBoard();
  }

  // Izgara normalde 10x10; adaylar arasında uzun kelime varsa en uzun kelimeye
  // göre büyür ve uzun kelimeler öncelikli yerleştirilir.
  function buildPuzzle(words, priority, target = WORDS_PER_PUZZLE) {
    const isLong = (w) => !CrosswordGenerator.fits(w, MAX_GRID);
    const long = words.filter(isLong);
    if (!long.length) {
      return CrosswordGenerator.generate(words, { target, maxSize: MAX_GRID, priority });
    }
    const longest = Math.max(...long.map((w) => CrosswordGenerator.toAnswer(w.en).length));
    const size = Math.min(MAX_GRID_LONG, Math.max(13, longest + 1));
    const prio = new Set(priority || []);
    // Aynı bulmacaya en fazla 2 uzun kelime: biri ızgarayı büyütür, diğeri onu keser
    for (const w of long.slice(0, 2)) prio.add(w.id);
    const pool = words.filter((w) => !isLong(w) || prio.has(w.id));
    return CrosswordGenerator.generate(pool, { target, maxSize: size, priority: prio });
  }

  function sizeBoard() {
    if (!puzzle) return;
    const avail = boardEl.parentElement.clientWidth - 4;
    const size = Math.max(20, Math.min(70, Math.floor(avail / puzzle.cols)));
    boardEl.style.setProperty('--cell', size + 'px');
    fitClueText();
  }

  // İpucu yazısını kutuya sığana kadar küçült
  function fitClueText() {
    const cell = parseFloat(getComputedStyle(boardEl).getPropertyValue('--cell'));
    for (const part of boardEl.querySelectorAll('.clue-part')) {
      const txt = part.firstChild;
      let fs = Math.min(13, cell * (part.parentElement.classList.contains('split') ? 0.19 : 0.21));
      txt.style.fontSize = fs + 'px';
      txt.style.overflowWrap = '';
      const overflows = () => txt.scrollHeight > txt.clientHeight + 1 || txt.scrollWidth > txt.clientWidth + 1;
      while (fs > 7 && overflows()) {
        fs -= 0.5;
        txt.style.fontSize = fs + 'px';
      }
      // En küçük boyutta hâlâ sığmıyorsa kelimeyi bölmeye izin ver
      if (overflows()) txt.style.overflowWrap = 'anywhere';
    }
  }

  function cellsOf(w) {
    return Array.from({ length: w.answer.length }, (_, k) =>
      [w.row + (w.across ? 0 : k), w.col + (w.across ? k : 0)]);
  }

  // Kelime sırası: ipucu karelerinin konumuna göre (yukarıdan aşağı, soldan sağa)
  function orderedWords() {
    return [...puzzle.words].sort((a, b) =>
      a.clueRow - b.clueRow || a.clueCol - b.clueCol || (a.across ? -1 : 1));
  }

  function currentWordIdx() {
    const cw = cellWords[cur.r][cur.c];
    const idx = cur.across ? cw.across : cw.down;
    if (idx >= 0) return idx;
    cur.across = !cur.across;
    return cur.across ? cw.across : cw.down;
  }

  function highlight() {
    const idx = currentWordIdx();
    const w = puzzle.words[idx];
    for (const row of cellEls) for (const el of row) el.classList.remove('in-word', 'active');
    for (const [r, c] of cellsOf(w)) cellEls[r][c].classList.add('in-word');
    cellEls[cur.r][cur.c].classList.add('active');
    clueEls.forEach((el, i) => el && el.classList.toggle('current', i === idx));

    $('clueBarNum').textContent = w.across ? '→' : '↓';
    $('clueBarText').textContent = `${w.clue} ${w.pattern}`;
  }

  function paintCell(r, c) {
    const el = cellEls[r][c];
    el.querySelector('b').textContent = entries[r][c];
    el.classList.remove('wrong');
    el.classList.toggle('revealed', revealed.has(r + ',' + c));
    updateWordStatus(r, c);
  }

  // Bu kareden geçen kelimeler doğru tamamlandı mı? Tamamlandıysa baştan sona
  // doğru sırayla yeşile boya; sonradan bozulursa yeşili kaldır.
  function updateWordStatus(r, c) {
    for (const dir of ['across', 'down']) {
      const idx = cellWords[r][c][dir];
      if (idx < 0) continue;
      const w = puzzle.words[idx];
      const cells = cellsOf(w);
      const correct = cells.every(([rr, cc]) => entries[rr][cc] === puzzle.grid[rr][cc]);
      if (correct && !doneWords.has(idx)) {
        doneWords.add(idx);
        if (solveTimes[idx] == null && !cells.some(([rr, cc]) => revealed.has(rr + ',' + cc))) {
          solveTimes[idx] = Date.now() - startTime;
        }
        animateWord(idx, cells);
      } else if (!correct && doneWords.has(idx)) {
        doneWords.delete(idx);
        for (const [rr, cc] of cells) {
          const cw = cellWords[rr][cc];
          if (!doneWords.has(cw.across) && !doneWords.has(cw.down)) cellEls[rr][cc].classList.remove('correct');
        }
      }
    }
  }

  const STEP_MS = 110; // harfler arası gecikme (baştan sona dalga)
  function animateWord(idx, cells) {
    const board = puzzle;
    cells.forEach(([r, c], i) => {
      setTimeout(() => {
        if (puzzle !== board || !doneWords.has(idx)) return;
        const el = cellEls[r][c];
        el.classList.add('correct');
        el.classList.remove('pop');
        void el.offsetWidth; // animasyonu yeniden başlat
        el.classList.add('pop');
      }, i * STEP_MS);
    });
  }

  // ---------- Etkileşim ----------
  function focusInput() {
    resetInput();
    input.focus({ preventScroll: true });
  }

  function selectWord(idx) {
    const w = puzzle.words[idx];
    [cur.r, cur.c] = [w.row, w.col]; // kelimenin ilk harfinden başla
    cur.across = w.across;
    highlight();
    focusInput();
  }

  function onCellClick(r, c) {
    if (cur.r === r && cur.c === c) {
      const cw = cellWords[r][c];
      if (cw.across >= 0 && cw.down >= 0) cur.across = !cur.across;
    } else {
      cur.r = r; cur.c = c;
      const cw = cellWords[r][c];
      if (cur.across && cw.across < 0) cur.across = false;
      else if (!cur.across && cw.down < 0) cur.across = true;
    }
    highlight();
    focusInput();
  }

  // Mobil klavyeler (özellikle Android/Gboard) harfleri "kelime oluşturma"
  // (composition) modunda gönderir: her tuşta e.data tüm kelimeyi taşır ve
  // beforeinput iptal edilemez. Bu yüzden gizli kutunun değerini izleyip sadece
  // farkı işliyoruz. Kutu her zaman bir boşlukla (SENTINEL) başlar; boşluk
  // silinirse bu, kutu boşken basılan geri tuşu demektir.
  const SENTINEL = ' ';
  let typedBuf = '';

  function resetInput() {
    typedBuf = '';
    input.value = SENTINEL;
    try { input.setSelectionRange(1, 1); } catch (e) { /* bazı tarayıcılar */ }
  }

  const toLetter = (ch) => {
    const u = ch.replace(/[ıİ]/g, 'I').toUpperCase();
    return /^[A-Z]$/.test(u) ? u : '';
  };

  function onInput(e) {
    const v = input.value;
    if (solved || !puzzle) { resetInput(); return; }
    if (!v.startsWith(SENTINEL)) {
      // Sentinel silindi: boş kutuda geri tuşu
      for (let i = 0; i < typedBuf.length; i++) backspace();
      backspace();
      resetInput();
      return;
    }
    const now = v.slice(SENTINEL.length);
    // Önceki hâl ile ortak başlangıç; fazlası silinmiş, eksiği yeni yazılmış
    let k = 0;
    while (k < now.length && k < typedBuf.length && now[k] === typedBuf[k]) k++;
    for (let i = typedBuf.length - 1; i >= k; i--) if (toLetter(typedBuf[i])) backspace();
    for (const ch of now.slice(k)) { const L = toLetter(ch); if (L) typeLetter(L); }
    typedBuf = now;
    // Kelime oluşturma sürmüyorsa kutuyu hemen sıfırla (masaüstü, iOS)
    if (!e.isComposing) resetInput();
  }

  function onKeyDown(e) {
    const moves = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dr, dc] = moves[e.key];
      const wantAcross = dc !== 0;
      const cw = cellWords[cur.r][cur.c];
      if (cur.across !== wantAcross && (wantAcross ? cw.across : cw.down) >= 0) {
        cur.across = wantAcross;
      } else {
        let r = cur.r + dr, c = cur.c + dc;
        while (inBounds(r, c) && !puzzle.grid[r][c]) { r += dr; c += dc; }
        if (inBounds(r, c)) { cur.r = r; cur.c = c; }
        const ncw = cellWords[cur.r][cur.c];
        if ((wantAcross ? ncw.across : ncw.down) >= 0) cur.across = wantAcross;
      }
      highlight();
    } else if (e.key === 'Tab' || e.key === 'Enter') {
      e.preventDefault();
      jumpWord(e.shiftKey ? -1 : 1);
      highlight();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      if (!solved && !revealed.has(cur.r + ',' + cur.c)) { entries[cur.r][cur.c] = ''; paintCell(cur.r, cur.c); }
    } else if (e.key === ' ') {
      e.preventDefault();
      onCellClick(cur.r, cur.c);
    }
  }

  const inBounds = (r, c) => r >= 0 && c >= 0 && r < puzzle.rows && c < puzzle.cols;

  function typeLetter(ch) {
    touched = true;
    if (!revealed.has(cur.r + ',' + cur.c)) {
      entries[cur.r][cur.c] = ch;
      paintCell(cur.r, cur.c);
    }
    const cells = cellsOf(puzzle.words[currentWordIdx()]);
    const pos = cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
    // Her zaman bir sonraki kareye geç (kesişimden gelen dolu harfi de sırayla geç);
    // böylece kelime baştan sona yazılınca harfler kaymaz.
    const next = cells[pos + 1];
    if (next) [cur.r, cur.c] = next;
    else if (cells.every(([r, c]) => entries[r][c])) jumpWord(1, true);
    highlight();
    checkSolved();
  }

  function backspace() {
    if (entries[cur.r][cur.c] && !revealed.has(cur.r + ',' + cur.c)) {
      entries[cur.r][cur.c] = '';
      paintCell(cur.r, cur.c);
    } else {
      const cells = cellsOf(puzzle.words[currentWordIdx()]);
      const pos = cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
      if (pos > 0) {
        [cur.r, cur.c] = cells[pos - 1];
        if (!revealed.has(cur.r + ',' + cur.c)) {
          entries[cur.r][cur.c] = '';
          paintCell(cur.r, cur.c);
        }
      }
    }
    highlight();
  }

  function jumpWord(dir, preferEmpty) {
    const order = orderedWords();
    let i = order.indexOf(puzzle.words[currentWordIdx()]);
    for (let step = 0; step < order.length; step++) {
      i = (i + dir + order.length) % order.length;
      const w = order[i];
      const empty = cellsOf(w).find(([r, c]) => !entries[r][c]);
      if (!preferEmpty || empty) {
        [cur.r, cur.c] = [w.row, w.col]; // kelimenin ilk harfinden başla
        cur.across = w.across;
        return;
      }
    }
  }

  // ---------- Kontrol / açma ----------
  function checkAll() {
    let wrong = 0, empty = 0;
    puzzle.grid.forEach((row, r) => row.forEach((ch, c) => {
      if (!ch) return;
      if (!entries[r][c]) empty++;
      else if (entries[r][c] !== ch) {
        wrong++;
        cellEls[r][c].classList.add('wrong');
        const cw = cellWords[r][c];
        for (const idx of [cw.across, cw.down]) if (idx >= 0) puzzleWrong.add(idx);
      }
    }));
    touched = true;
    if (wrong) setStatus(`${wrong} yanlış harf var (kırmızı).`, 'bad');
    else if (empty) setStatus(`Şimdiye kadar hepsi doğru. ${empty} boş kare kaldı.`, 'good');
    checkSolved();
  }

  function reveal(r, c) {
    touched = true;
    entries[r][c] = puzzle.grid[r][c];
    revealed.add(r + ',' + c);
    paintCell(r, c);
  }

  function revealLetter() {
    if (solved) return;
    reveal(cur.r, cur.c);
    // İmleci bir sonraki kareye taşı (açılan karede kalıp harf yutmasın)
    const cells = cellsOf(puzzle.words[currentWordIdx()]);
    const pos = cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
    if (cells[pos + 1]) [cur.r, cur.c] = cells[pos + 1];
    highlight();
    checkSolved();
  }

  function revealWord() {
    if (solved) return;
    for (const [r, c] of cellsOf(puzzle.words[currentWordIdx()])) {
      if (entries[r][c] !== puzzle.grid[r][c]) reveal(r, c);
    }
    highlight();
    checkSolved();
  }

  function revealAll() {
    if (solved) return;
    doneBeforeGiveUp = new Set(doneWords);
    puzzle.grid.forEach((row, r) => row.forEach((ch, c) => {
      if (ch && entries[r][c] !== ch) reveal(r, c);
    }));
    finish(true);
  }

  function checkSolved() {
    if (solved) return;
    const done = puzzle.grid.every((row, r) => row.every((ch, c) => !ch || entries[r][c] === ch));
    if (done) finish(false);
  }

  function finish(gaveUp) {
    solved = true;
    stopTimer();
    boardEl.classList.add('solved');
    const time = timerEl.textContent;
    const helped = revealed.size;
    $('resultTitle').textContent = gaveUp ? 'Çözüm' : 'Tebrikler!';
    $('resultSummary').textContent = gaveUp
      ? 'Çözüm gösterildi. Aşağıdaki kelimeleri tekrar gözden geçir.'
      : `${puzzle.words.length} kelimeyi ${time} sürede çözdün` + (helped ? ` (${helped} harf açıldı).` : ', hiç yardım almadan!');
    setStatus(gaveUp ? 'Çözüm gösterildi.' : 'Bulmaca tamamlandı!', gaveUp ? '' : 'good');
    recordCurrent(gaveUp ? 'gaveUp' : 'completed');

    const list = $('wordReview');
    list.innerHTML = '';
    const sorted = [...puzzle.words].sort((a, b) => a.word.en.localeCompare(b.word.en));
    for (const w of sorted) {
      const li = document.createElement('li');
      const usedHelp = cellsOf(w).some(([r, c]) => revealed.has(r + ',' + c));
      li.innerHTML = '<span class="en"></span> — <span class="tr"></span>';
      li.querySelector('.en').textContent = w.word.en;
      li.querySelector('.tr').textContent = w.word.tr;
      if (usedHelp && !gaveUp) {
        const t = document.createElement('span');
        t.className = 'tag';
        t.textContent = 'yardımla';
        li.appendChild(t);
      }
      if (w.word.note) {
        const n = document.createElement('span');
        n.className = 'note';
        n.textContent = w.word.note;
        li.appendChild(n);
      }
      list.appendChild(li);
    }
    input.blur();
    if (typeof dialog.showModal === 'function') dialog.showModal();
  }

  // ---------- Analiz kaydı ----------
  // Her kelime için sonuç: solved (yardımsız), helped (bazı harfler açıldı),
  // revealed (tamamen açıldı / çözüm gösterildi), missed (bulunamadan bırakıldı).
  function recordCurrent(status) {
    if (!puzzle || recorded) return;
    if (status === 'abandoned' && !touched) return; // hiç dokunulmamış bulmacayı sayma
    recorded = true;
    const words = puzzle.words.map((w, idx) => {
      const cells = cellsOf(w);
      const correct = cells.every(([r, c]) => entries[r][c] === puzzle.grid[r][c]);
      const rev = cells.filter(([r, c]) => revealed.has(r + ',' + c)).length;
      let result;
      if (status === 'gaveUp' && doneBeforeGiveUp && !doneBeforeGiveUp.has(idx)) result = 'revealed';
      else if (!correct) result = 'missed';
      else if (rev === 0) result = 'solved';
      else if (rev === cells.length) result = 'revealed';
      else result = 'helped';
      return {
        id: w.word.id, en: w.word.en, result,
        wrong: puzzleWrong.has(idx),
        solveMs: result === 'solved' ? solveTimes[idx] ?? null : null,
      };
    });
    StatsService.recordPuzzle({
      section, size: `${puzzle.rows}×${puzzle.cols}`,
      durationMs: Date.now() - startTime, status, words,
    });
  }

  // ---------- Yardımcılar ----------
  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
  }

  function startTimer() {
    stopTimer();
    startTime = Date.now();
    timerEl.textContent = '00:00';
    timerId = setInterval(() => {
      const s = Math.floor((Date.now() - startTime) / 1000);
      timerEl.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 1000);
  }

  function stopTimer() {
    clearInterval(timerId);
  }

  window.App = { startWithWords, showView };
  init();
})();
