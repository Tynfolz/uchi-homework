// UchiHomework v4 — простой скрипт (консоль / Tampermonkey)
// Умеет: текстовые поля, <select>, выбор вариантов ответа (А/Б/В, radio/checkbox).
// Панель с ответами и автоклик по «Продолжить».
(async () => {
  if (window.__uchiHomeworkLoaded) { console.log('UchiHomework: уже загружен'); return; }
  window.__uchiHomeworkLoaded = true;

  const TICK_MS = 800;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /* ============================ ПАНЕЛЬ ============================ */
  const CSS = `
    #uchiHomeworkPanel { position: fixed; top: 8px; right: 8px; z-index: 2147483647;
      background: #101a14; border: 2px solid #2e9e4f; border-radius: 10px; padding: 8px 12px;
      max-width: 340px; box-shadow: 0 4px 16px rgba(0,0,0,.5);
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #d9f2e2; }
    #uchiHomeworkPanel b { color: #3ddc84; }
    #uchiHomeworkPanel .uh-ans { margin: 4px 0; padding: 4px 6px; background: #182a1f; border-radius: 6px; word-break: break-word; }
    #uchiHomeworkPanel .uh-close { cursor: pointer; float: right; color: #7fa58c; margin-left: 8px; user-select: none; }
    #uchiHomeworkPanel .uh-num { font-size: 12px; color: #8fb39c; }
    #uchiHomeworkPanel .uh-status { font-size: 12px; color: #d0b45a; margin-top: 3px; min-height: 1em; }
  `;

  const ensurePanel = (doc) => {
    if (!doc || !doc.body) return null;
    let panel = doc.getElementById('uchiHomeworkPanel');
    if (panel) return panel;
    if (!doc.getElementById('uchiHomeworkStyle')) {
      const st = doc.createElement('style');
      st.id = 'uchiHomeworkStyle';
      st.textContent = CSS;
      (doc.head || doc.documentElement).appendChild(st);
    }
    panel = doc.createElement('div');
    panel.id = 'uchiHomeworkPanel';
    panel.innerHTML =
      '<span class="uh-close" title="закрыть">✕</span><b>Ответы</b>' +
      '<div class="uh-num"></div><div class="uh-ans">…</div><div class="uh-status"></div>';
    panel.querySelector('.uh-close').addEventListener('click', () => {
      window.__uchiHomeworkHidden = true;
      panel.remove();
    });
    doc.body.appendChild(panel);
    return panel;
  };

  const render = (doc, html, numLabel, statusText) => {
    const panel = ensurePanel(doc);
    if (!panel) return;
    if (numLabel !== undefined) panel.querySelector('.uh-num').textContent = numLabel || '';
    if (html !== undefined) panel.querySelector('.uh-ans').innerHTML = html;
    if (statusText !== undefined) panel.querySelector('.uh-status').textContent = statusText || '';
  };

  const setStatus = (doc, text) => {
    const panel = ensurePanel(doc);
    if (panel) panel.querySelector('.uh-status').textContent = text || '';
  };

  /* ======================= обход документов ======================= */
  const allDocs = () => {
    const out = [document];
    const walk = (doc, depth) => {
      if (depth > 4) return;
      let frames = [];
      try { frames = [...doc.querySelectorAll('iframe')]; } catch (e) {}
      for (const f of frames) {
        let d = null;
        try { d = f.contentDocument; } catch (e) { d = null; }
        if (d && d.documentElement) { out.push(d); walk(d, depth + 1); }
      }
    };
    walk(document, 0);
    return out;
  };

  const deepQuery = (root, sel) => {
    const out = [];
    const seen = new Set();
    const visit = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      try { out.push(...node.querySelectorAll(sel)); } catch (e) {}
      let all = [];
      try { all = [...node.querySelectorAll('*')]; } catch (e) {}
      for (const el of all) if (el.shadowRoot) visit(el.shadowRoot);
    };
    visit(root);
    return out;
  };

  const visible = (el) => {
    try {
      if (!el || !el.isConnected) return false;
      const win = el.ownerDocument.defaultView;
      if (!win) return false;
      const st = win.getComputedStyle(el);
      if (!st || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      if (!r || (r.width === 0 && r.height === 0)) return false;
      return el.getClientRects().length > 0;
    } catch (e) { return false; }
  };

  /* ============================ ПОЛЯ ============================ */
  const FIELD_SEL =
    'input[type="text"], input[type="number"], input[type="tel"], input[type="search"], ' +
    'textarea, [contenteditable="true"], [contenteditable=""], input:not([type]), select';

  const findFields = (doc) =>
    deepQuery(doc, FIELD_SEL).filter((el) => {
      try {
        if (el.disabled || el.readOnly) return false;
        const t = (el.type || '').toLowerCase();
        if (/^(radio|checkbox|hidden|submit|button|file)$/.test(t)) return false;
      } catch (e) {}
      return visible(el);
    });

  const fillField = (el, value) => {
    const win = el.ownerDocument.defaultView || window;
    const v = String(value);

    // <select> — выбираем по тексту или значению
    if (el.tagName === 'SELECT') {
      const want = norm(v).toLowerCase();
      const opts = [...el.options];
      let opt = opts.find((o) => norm(o.textContent).toLowerCase() === want || norm(o.value).toLowerCase() === want);
      if (!opt) opt = opts.find((o) => {
        const t = norm(o.textContent).toLowerCase();
        return t && (t.includes(want) || want.includes(t));
      });
      if (!opt) return false;
      const proto = win.HTMLSelectElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, opt.value); else el.value = opt.value;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
      return true;
    }

    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }

    // клавиши — на случай, если обработчик слушает keydown/keypress/keyup
    for (const ch of [...v].slice(0, 60)) {
      const keyCode = ch.charCodeAt(0);
      try {
        el.dispatchEvent(new win.KeyboardEvent('keydown', { key: ch, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true }));
        el.dispatchEvent(new win.KeyboardEvent('keypress', { key: ch, keyCode, which: keyCode, charCode: keyCode, bubbles: true, cancelable: true, composed: true }));
        el.dispatchEvent(new win.KeyboardEvent('keyup', { key: ch, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true }));
      } catch (e) {}
    }

    if (el.isContentEditable) {
      el.textContent = v;
      try { el.dispatchEvent(new win.InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: v })); } catch (e) {}
      el.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertText', data: v }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
    } else {
      const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, v); else el.value = v;
      try { el.dispatchEvent(new win.InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: v })); } catch (e) {}
      el.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertText', data: v }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
    }

    // уводим фокус — часто именно на blur включается кнопка «Продолжить»
    try { el.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true })); } catch (e) {}
    try { el.blur(); } catch (e) {}
    return true;
  };

  /* ============================ КНОПКА ============================ */
  const BTN_SEL =
    'button, [role="button"], input[type="submit"], input[type="button"], a.btn, .btn, ' +
    '[class*="button" i], [class*="btn" i], [data-testid*="button" i]';

  const btnText = (el) => {
    let t = '';
    try { t = (el.innerText || '').trim(); } catch (e) {}
    if (!t) t = (el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
    return norm(t);
  };

  const isDisabled = (el) => {
    try {
      if (!el) return true;
      if (el.disabled) return true;
      if (el.getAttribute('aria-disabled') === 'true') return true;
      if (el.matches('[disabled]')) return true;
      const cls = String(el.getAttribute('class') || '');
      if (/(^|[\s_-])disabled($|[\s_-])/i.test(cls)) return true;
    } catch (e) {}
    return false;
  };

  const CONTINUE_RE = /^(продолжить|готово|ответить|проверить|далее|дальше|next|continue|check|submit)$/i;

  const findContinue = (doc, includeDisabled) => {
    let best = null, bestScore = 99;
    for (const el of deepQuery(doc, BTN_SEL)) {
      const t = btnText(el);
      if (!t || t.length > 40) continue;
      if (!CONTINUE_RE.test(t)) continue;
      if (!visible(el)) continue;
      if (!includeDisabled && isDisabled(el)) continue;
      let sc;
      if (/^продолжить$/i.test(t)) sc = 0;
      else if (/^(готово|ответить|проверить)$/i.test(t)) sc = 1;
      else if (/^(далее|дальше|next|continue)$/i.test(t)) sc = 2;
      else sc = 3;
      if (sc < bestScore) { bestScore = sc; best = el; }
    }
    return best;
  };

  /* ===================== «настоящий» клик мышью ===================== */
  const mouseClick = async (el) => {
    if (!el || !el.isConnected) return false;
    const doc = el.ownerDocument;
    const win = doc.defaultView || window;

    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
    await sleep(rnd(90, 180));

    let box = el.getBoundingClientRect();
    if (!box.width && !box.height && el.parentElement) box = el.parentElement.getBoundingClientRect();
    const x = Math.round(box.left + box.width * rnd(0.35, 0.65));
    const y = Math.round(box.top + box.height * rnd(0.35, 0.65));

    let under = el;
    try {
      const hit = doc.elementFromPoint(x, y);
      if (hit && (hit === el || el.contains(hit))) under = hit;
    } catch (e) {}

    const makeEv = (type, extra) => {
      const init = Object.assign({
        bubbles: true, cancelable: true, composed: true, view: win,
        clientX: x, clientY: y,
        screenX: x + (win.screenX || 0), screenY: y + (win.screenY || 0),
        button: 0, buttons: 1, detail: 1, relatedTarget: null,
        ctrlKey: false, shiftKey: false, altKey: false, metaKey: false
      }, extra || {});
      if (type.indexOf('pointer') === 0) {
        init.pointerId = 1; init.pointerType = 'mouse'; init.isPrimary = true;
        init.width = 1; init.height = 1;
        init.pressure = type === 'pointerdown' ? 0.5 : 0;
        try { return new win.PointerEvent(type, init); } catch (e) {}
      }
      return new win.MouseEvent(type, init);
    };

    const fire = (node, type, extra) => {
      try { node.dispatchEvent(makeEv(type, extra)); }
      catch (e) { try { node.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true })); } catch (e2) {} }
    };

    // enter-события не всплывают — шлём их по всей цепочке предков
    const chain = [];
    for (let n = under; n && n.nodeType === 1; n = n.parentElement) chain.push(n);
    chain.reverse();
    for (const n of chain) {
      fire(n, 'pointerenter', { bubbles: false, buttons: 0 });
      fire(n, 'mouseenter', { bubbles: false, buttons: 0 });
    }

    fire(under, 'pointerover', { buttons: 0 });
    fire(under, 'mouseover', { buttons: 0 });
    fire(under, 'pointermove', { buttons: 0 });
    fire(under, 'mousemove', { buttons: 0 });
    await sleep(rnd(40, 120));

    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }

    fire(el, 'pointerdown');
    fire(el, 'mousedown');
    await sleep(rnd(50, 140));
    fire(el, 'pointerup', { buttons: 0 });
    fire(el, 'mouseup', { buttons: 0 });
    fire(el, 'click', { buttons: 0, detail: 1 });
    return true;
  };

  const keyActivate = async (el) => {
    const win = el.ownerDocument.defaultView || window;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    for (const key of ['Enter', ' ']) {
      const keyCode = key === 'Enter' ? 13 : 32;
      for (const type of ['keydown', 'keypress', 'keyup']) {
        try {
          el.dispatchEvent(new win.KeyboardEvent(type, {
            key, code: key === 'Enter' ? 'Enter' : 'Space',
            keyCode, which: keyCode, charCode: key === ' ' ? 32 : 0,
            bubbles: true, cancelable: true, composed: true
          }));
        } catch (e) {}
        await sleep(35);
      }
    }
  };

  /* ======================= ВАРИАНТЫ ОТВЕТА ======================= */
  const RU_LETTERS = 'АБВГДЕЖЗИКЛМНОПРСТУФ';

  const OPTION_SEL =
    'button, [role="button"], [role="radio"], [role="checkbox"], [role="option"], label, li, ' +
    '[class*="variant" i], [class*="option" i], [class*="choice" i], ' +
    '[data-testid*="variant" i], [data-testid*="option" i], [data-testid*="answer" i]';

  const looksOptionLabel = (el) => {
    const t = btnText(el);
    return /^(вариант\s*)?[А-ЯЁA-Z]\s*[).:\-–—]?$/i.test(t) || /^[А-ЯЁA-Z]\s*[).:]\s*\S/.test(t);
  };

  const OPTION_MARK =
    '[class*="variant" i], [class*="option" i], [class*="choice" i], [class*="answer" i], [role="radiogroup"]';

  // сужаем пул: сначала «буквенные» плашки, потом элементы внутри блока ответов
  const chooseOptionPool = (cands) => {
    if (cands.length <= 2) return cands;
    const lettered = cands.filter(looksOptionLabel);
    if (lettered.length >= 2) return lettered;
    const marked = [];
    for (const el of cands) {
      try { if (el.closest(OPTION_MARK)) marked.push(el); } catch (e) {}
    }
    if (marked.length >= 2) return marked;
    return cands;
  };

  const optionCandidates = (doc) => {
    const cands = deepQuery(doc, OPTION_SEL).filter((el) => {
      try {
        if (el.closest('#uchiHomeworkPanel')) return false;
        if (!visible(el) || isDisabled(el)) return false;
        const t = btnText(el);
        if (!t || t.length > 80) return false;
        if (CONTINUE_RE.test(t)) return false;
        if (el.querySelector('input[type="text"], input[type="number"], textarea, select')) return false;
      } catch (e) { return false; }
      return true;
    });
    // оставляем самые «глубокие» элементы, чтобы не было дублей «li > button»
    const leaves = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)));
    return chooseOptionPool(leaves);
  };

  const optionKeyOf = (el) => {
    try {
      const attrs = ['data-value', 'data-key', 'data-variant', 'data-option', 'data-id', 'data-answer', 'value', 'id', 'name'];
      for (const a of attrs) {
        const v = (el.getAttribute(a) || '').trim();
        if (v) return v.toLowerCase();
      }
      const inp = el.querySelector('input[type="radio"], input[type="checkbox"]');
      if (inp) return String(inp.value || '').trim().toLowerCase();
    } catch (e) {}
    return '';
  };

  const labelFor = (key) => {
    const k = String(key).trim().toLowerCase();
    if (/^[a-z]$/.test(k)) {
      const i = k.charCodeAt(0) - 97;
      if (i >= 0 && i < RU_LETTERS.length) return RU_LETTERS[i];
    }
    return String(key).toUpperCase();
  };

  const matchesLabel = (text, letter) => {
    const t = norm(text).toLowerCase();
    const l = String(letter).toLowerCase();
    if (!t) return false;
    if (t === l) return true;
    return new RegExp('^(вариант\\s*)?' + l + '\\s*[).:\\-–—]').test(t);
  };

  const isSelected = (el) => {
    try {
      if (el.matches('[aria-checked="true"], [aria-pressed="true"], [aria-selected="true"]')) return true;
      const cls = String(el.getAttribute('class') || '');
      if (/(^|[\s_-])(selected|active|checked|chosen|picked)([\s_-]|$)/i.test(cls)) return true;
      const inp = el.matches('input') ? el : el.querySelector('input[type="radio"], input[type="checkbox"]');
      if (inp && inp.checked) return true;
    } catch (e) {}
    return false;
  };

  const clickOption = async (el) => {
    await mouseClick(el);
    // нативный radio/checkbox внутри label мог не переключиться — добиваем
    try {
      const inp = el.matches('input') ? el : el.querySelector('input[type="radio"], input[type="checkbox"]');
      if (inp && !inp.checked) inp.click();
    } catch (e) {}
    await sleep(rnd(120, 260));
  };

  // group = { keys: ['a','b','c'], rights: ['b'] }
  const chooseVariants = async (doc, group) => {
    if (!group || !group.keys || !group.keys.length) return false;
    const cands = optionCandidates(doc);
    if (!cands.length) return false;

    // 1) сопоставление по атрибутам (data-*, value, id, name), 2) по букве, 3) по порядку
    const map = new Map();
    const used = new Set();

    for (const key of group.keys) {
      const k = String(key).toLowerCase();
      let hit = cands.find((el) => !used.has(el) && optionKeyOf(el) === k);
      if (!hit) hit = cands.find((el) => {
        if (used.has(el)) return false;
        const kk = optionKeyOf(el);
        return kk && (kk.endsWith('-' + k) || kk.endsWith('_' + k) || kk.startsWith(k + '-') || kk.startsWith(k + '_'));
      });
      if (hit) { map.set(key, hit); used.add(hit); }
    }

    if (map.size < group.keys.length) {
      for (const key of group.keys) {
        if (map.has(key)) continue;
        const letter = labelFor(key);
        const hit = cands.find((el) => !used.has(el) && matchesLabel(btnText(el), letter));
        if (hit) { map.set(key, hit); used.add(hit); }
      }
    }

    // позиционный фолбэк: порядок ключей = порядок вариантов на странице
    if (map.size < group.keys.length && cands.length >= group.keys.length) {
      group.keys.forEach((key, i) => {
        if (map.has(key)) return;
        const el = cands[i];
        if (!used.has(el)) { map.set(key, el); used.add(el); }
      });
    }

    const rights = (group.rights || []).map((k) => map.get(k)).filter(Boolean);
    if (!rights.length) return false;

    for (const el of rights) {
      if (isSelected(el)) continue;
      setStatus(doc, 'выбираю вариант ' + norm(btnText(el)).slice(0, 12) + '…');
      await clickOption(el);
      const ok = isSelected(el);
      console.debug('[UchiHomework] вариант', norm(btnText(el)).slice(0, 20), ok ? 'выбран' : 'не подтвердился');
    }
    return true;
  };

  /* ======================= состояние страницы ======================= */
  const exerciseNum = (doc) => {
    try {
      const t = doc.body ? doc.body.textContent || '' : '';
      const m = t.match(/Упражнени[ея]\s+(\d+)\s+из\s+(\d+)/i);
      return m ? m[1] + '/' + m[2] : '';
    } catch (e) { return ''; }
  };

  let btnSeq = 0;
  const btnId = (el) => {
    if (!el) return '-';
    let id = '';
    try { id = el.getAttribute('data-uh-id') || ''; } catch (e) {}
    if (!id) { id = String(++btnSeq); try { el.setAttribute('data-uh-id', id); } catch (e) {} }
    return id + (el.isConnected ? '' : '!');
  };

  const viewSig = (doc) => {
    const btn = findContinue(doc, true);
    const vals = findFields(doc).map((el) => (el.isContentEditable ? el.textContent : el.value) || '').join('\u0001');
    const sel = deepQuery(doc, '[aria-checked="true"], [aria-pressed="true"], [aria-selected="true"], [class*="selected" i], [class*="active" i]')
      .map((el) => btnText(el).slice(0, 12)).join(',');
    return [
      exerciseNum(doc),
      btnId(btn),
      btn ? btnText(btn).slice(0, 20) : '-',
      vals.length,
      vals.slice(0, 120),
      sel.slice(0, 80)
    ].join('|');
  };

  const waitForFields = async (doc, timeout) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const f = findFields(doc);
      if (f.length) return f;
      if (findContinue(doc)) return [];    // вопрос без полей — сразу кнопка
      if (optionCandidates(doc).length) return []; // вопрос с вариантами
      await sleep(250);
    }
    return findFields(doc);
  };

  const clickContinueUntilAdvance = async (doc) => {
    const before = viewSig(doc);
    for (let i = 0; i < 12; i++) {
      if (viewSig(doc) !== before) return true;

      const btn = findContinue(doc, false);
      if (!btn) {
        await sleep(300);
        if (viewSig(doc) !== before) return true;
        continue;
      }

      const mode = i % 4;
      if (mode === 0) await mouseClick(btn);
      else if (mode === 1) { try { btn.click(); } catch (e) {} }
      else if (mode === 2) await keyActivate(btn);
      else {
        const parent = btn.parentElement;
        if (parent && parent !== doc.body) await mouseClick(parent);
        else await mouseClick(btn);
      }

      for (let w = 0; w < 20; w++) {
        await sleep(120);
        if (viewSig(doc) !== before) return true;
      }
    }
    return false;
  };

  /* =========================== РЕШЕНИЕ =========================== */
  const solve = async (doc, pack) => {
    const startNum = exerciseNum(doc);
    const qInputs = (pack.inputs || []).slice();
    const qDropdown = (pack.dropdown || []).slice();
    const groups = (pack.variants || []).slice();
    let gi = 0;

    const maxSteps = Math.max(2, Math.min(10, qInputs.length + qDropdown.length + groups.length + 2));
    let steps = 0;

    while (steps++ < maxSteps) {
      if (exerciseNum(doc) && exerciseNum(doc) !== startNum) return true;

      // варианты ответа
      if (gi < groups.length) {
        const clicked = await chooseVariants(doc, groups[gi]);
        if (clicked) {
          gi++;
          await sleep(rnd(300, 700));
        }
      }

      let fields = await waitForFields(doc, steps === 1 ? 9000 : 3000);

      if (fields.length && (qInputs.length || qDropdown.length)) {
        setStatus(doc, 'вписываю ответ…');
        await sleep(rnd(1200, 2400));
        fields = findFields(doc);

        for (const el of fields) {
          if (el.tagName === 'SELECT') {
            if (!qDropdown.length) continue;
            if (el.selectedIndex > 0) continue;
            fillField(el, qDropdown.shift());
          } else {
            if (!qInputs.length) continue;
            const cur = String((el.isContentEditable ? el.textContent : el.value) || '');
            if (cur.trim()) continue;
            fillField(el, qInputs.shift());
          }
        }
        await sleep(rnd(350, 750));
      }

      setStatus(doc, 'жму «Продолжить»…');
      const advanced = await clickContinueUntilAdvance(doc);
      if (!advanced) { setStatus(doc, 'не смог нажать «Продолжить»'); return false; }

      await sleep(rnd(500, 1100));
      if (exerciseNum(doc) && exerciseNum(doc) !== startNum) return true;
      if (!qInputs.length && !qDropdown.length && gi >= groups.length && !findFields(doc).length) continue;
    }
    return true;
  };

  /* ============================ ОТВЕТЫ ============================ */
  const parseGen = (gen) => {
    const d = gen && gen.data && gen.data.a && gen.data.a.data;
    const res = { inputs: [], dropdown: [], variants: [], html: 'Нет данных ответа' };
    if (!d) return res;

    if (d.inputs) {
      for (const q of Object.values(d.inputs)) res.inputs.push(...Object.values(q.answers || {}));
    }
    if (d.dropdown) {
      for (const q of Object.values(d.dropdown)) {
        res.dropdown.push(...Object.values(q.answers || {}).map((a) => a.expected || a.value));
      }
    }
    if (d.variants) {
      const isFlag = (v) => v && typeof v === 'object' && ('right' in v || 'is_right' in v || 'correct' in v);
      const entries = Object.entries(d.variants);
      if (entries.length && entries.every(([, v]) => isFlag(v))) {
        res.variants.push({
          keys: entries.map(([k]) => k),
          rights: entries.filter(([, v]) => v.right || v.is_right || v.correct).map(([k]) => k)
        });
      } else {
        for (const [, q] of entries) {
          const ans = (q && q.answers) || q;
          if (!ans || typeof ans !== 'object') continue;
          const es = Object.entries(ans).filter(([, v]) => v && typeof v === 'object');
          if (!es.length) continue;
          res.variants.push({
            keys: es.map(([k]) => k),
            rights: es.filter(([, v]) => v.right || v.is_right || v.correct).map(([k]) => k)
          });
        }
      }
    }

    // панель
    let html = '';
    if (res.inputs.length) {
      html += '<div class="uh-ans"><b>' + res.inputs.join(', ') + '</b></div>';
    }
    if (res.dropdown.length) {
      html += '<div class="uh-ans"><b>' + res.dropdown.join(', ') + '</b></div>';
    }
    if (res.variants.length) {
      html += '<div class="uh-ans"><b>' +
        res.variants.map((g) => g.rights.map(labelFor).join(', ')).filter(Boolean).join(' · ') +
        '</b></div>';
    }
    if (html) res.html = html;
    else res.html = '<div class="uh-ans">формат: ' + Object.keys(d).join(', ') + '</div>';

    return res;
  };

  const loadAnswers = async (uuid) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const r = await fetch(`https://uchi.ru/exercises/api/v1/students/gateway_sessions/${uuid}`, {
        credentials: 'include', headers: { Accept: 'application/json' }, signal: ctrl.signal
      });
      if (!r.ok) return { ok: false, error: `API вернул ${r.status}. Возможно, нужно войти в аккаунт.` };
      const j = await r.json();
      const gen = j && j.data && j.data.generation;
      if (!gen) return { ok: false, error: 'Ответ не найден' };
      return Object.assign({ ok: true }, parseGen(gen));
    } catch (e) {
      return { ok: false, error: 'Ошибка: ' + (e && e.message ? e.message : e) };
    } finally {
      clearTimeout(timer);
    }
  };

  const getUuid = (docs) => {
    const from = (s) => {
      const m = String(s || '').match(/homeworks\/student\/player\/([0-9a-f-]{36})/i);
      return m ? m[1] : null;
    };
    let u = from(location.href);
    if (u) return u;
    for (const d of docs) { try { u = from(d.location.href); } catch (e) { u = null; } if (u) return u; }
    for (const d of docs) {
      let frames = [];
      try { frames = [...d.querySelectorAll('iframe[src]')]; } catch (e) {}
      for (const f of frames) { u = from(f.getAttribute('src') || f.src); if (u) return u; }
    }
    return null;
  };

  const pickDoc = (docs) => {
    let best = null, bestScore = -1;
    for (const d of docs) {
      if (!d || !d.body) continue;
      let sc = 0;
      try { if (/Упражнени[ея]\s+\d+\s+из\s+\d+/i.test(d.body.textContent || '')) sc += 4; } catch (e) {}
      try { if (findFields(d).length) sc += 3; } catch (e) {}
      try { if (d.location && /homeworks\/student\/player\//i.test(d.location.href)) sc += 2; } catch (e) {}
      if (d !== document) sc += 1;
      if (sc > bestScore) { bestScore = sc; best = d; }
    }
    return best || (document.body ? document : null);
  };

  /* ============================= ЦИКЛ ============================= */
  let busy = false;
  let handledSig = '';
  let fetchKey = '';
  let cached = { inputs: [], dropdown: [], variants: [], html: '' };
  let lastFetchAt = 0;
  let lastFailFk = '';
  let solveFails = 0;

  const tick = async () => {
    if (busy || window.__uchiHomeworkHidden) return;

    const docs = allDocs();
    const doc = pickDoc(docs);
    if (!doc || !doc.body) return;

    const num = exerciseNum(doc);
    const numLabel = num ? 'Упр. ' + num.replace('/', ' из ') : '';
    const uuid = getUuid(docs);

    if (!uuid) {
      render(doc, 'Задание не найдено. Открой страницу задания (в адресе есть homeworks/student/player/…).', numLabel, '');
      return;
    }

    const fk = uuid + '|' + num;
    const sig = fk + '|' + viewSig(doc);
    if (sig === handledSig) return;

    busy = true;
    try {
      if (fk !== fetchKey) {
        if (fk === lastFailFk && Date.now() - lastFetchAt < 10000) return;
        const res = await loadAnswers(uuid);
        lastFetchAt = Date.now();
        if (!res.ok) {
          fetchKey = '';
          lastFailFk = fk;
          render(doc, res.error, numLabel, '');
          return;
        }
        fetchKey = fk;
        lastFailFk = '';
        cached = res;
        solveFails = 0;
      }

      render(doc, cached.html, numLabel, 'подготовка…');

      const sigNow = fk + '|' + viewSig(doc);
      if (sigNow === handledSig) return;

      const ok = await solve(doc, cached);
      if (ok) {
        handledSig = fk + '|' + viewSig(doc);
        solveFails = 0;
        setStatus(doc, '');
      } else {
        solveFails++;
        if (solveFails >= 3) {
          handledSig = fk + '|' + viewSig(doc);
          setStatus(doc, 'не получилось — нажми «Продолжить» вручную');
        } else {
          handledSig = '';
          setStatus(doc, 'попробую ещё раз…');
          await sleep(1500);
        }
      }
    } catch (e) {
      setStatus(doc, 'Ошибка: ' + (e && e.message ? e.message : e));
    } finally {
      busy = false;
    }
  };

  await tick();
  setInterval(tick, TICK_MS);
})();
