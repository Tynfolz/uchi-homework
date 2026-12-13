/* UchiHomework v3 — решатель для uchi.ru.
 *
 * Работает в MAIN-мире страницы (world: "MAIN"), поэтому:
 *   • fetch идёт с куками пользователя (как обычный запрос страницы);
 *   • DOM — родной, обработчики React/Vue видят наши события.
 *
 * Состояние «включено / выключено» приходит из расширения
 * через window.postMessage (см. content/bridge.js).
 */
(async () => {
  if (window.__uchiHomeworkLoaded) return;
  window.__uchiHomeworkLoaded = true;

  const ORIGIN = location.origin;
  const TICK_MS = 800;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ========================= состояние ========================= */
  const state = { enabled: true, hidden: false };

  let busy = false;
  let handledSig = '';
  let fetchKey = '';
  let cached = { answers: [], html: '' };
  let lastFetchAt = 0;
  let lastFailFk = '';
  let solveFails = 0;

  const toExt = (msg) => {
    try {
      window.postMessage(Object.assign({ __uh: 1, dir: 'to-ext' }, msg), ORIGIN);
    } catch (e) {}
  };

  /* ============================ ПАНЕЛЬ ============================ */
  const CSS = `
    #uchiHomeworkPanel { position: fixed; top: 8px; right: 8px; z-index: 2147483647;
      background: #101a14; border: 2px solid #2e9e4f; border-radius: 10px; padding: 8px 12px;
      max-width: 340px; box-shadow: 0 4px 16px rgba(0,0,0,.5);
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #d9f2e2; }
    #uchiHomeworkPanel .uh-head { display: flex; align-items: center; gap: 8px; }
    #uchiHomeworkPanel .uh-title { font-weight: 600; color: #3ddc84; margin-right: auto; }
    #uchiHomeworkPanel .uh-ans { margin: 4px 0; padding: 4px 6px; background: #182a1f; border-radius: 6px; word-break: break-word; }
    #uchiHomeworkPanel .uh-close { cursor: pointer; color: #7fa58c; user-select: none; font-size: 13px; }
    #uchiHomeworkPanel .uh-close:hover { color: #3ddc84; }
    #uchiHomeworkPanel .uh-num { font-size: 12px; color: #8fb39c; }
    #uchiHomeworkPanel .uh-status { font-size: 12px; color: #d0b45a; margin-top: 3px; min-height: 1em; }
    #uchiHomeworkPanel.uh-off { border-color: #2b3b31; }
    #uchiHomeworkPanel.uh-off .uh-body { opacity: .45; }
    /* тумблер */
    #uchiHomeworkPanel .uh-switch { position: relative; display: inline-block; width: 34px; height: 18px; flex: none; }
    #uchiHomeworkPanel .uh-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
    #uchiHomeworkPanel .uh-slider { position: absolute; inset: 0; background: #2b3b31; border-radius: 9px;
      cursor: pointer; transition: background .15s; }
    #uchiHomeworkPanel .uh-slider::before { content: ''; position: absolute; width: 14px; height: 14px;
      left: 2px; top: 2px; background: #d9f2e2; border-radius: 50%; transition: transform .15s;
      box-shadow: 0 1px 2px rgba(0,0,0,.4); }
    #uchiHomeworkPanel .uh-switch input:checked + .uh-slider { background: #2e9e4f; }
    #uchiHomeworkPanel .uh-switch input:checked + .uh-slider::before { transform: translateX(16px); }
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
      '<div class="uh-head">' +
        '<span class="uh-title">UchiHomework</span>' +
        '<label class="uh-switch" title="Включить / выключить">' +
          '<input type="checkbox" class="uh-toggle">' +
          '<span class="uh-slider"></span>' +
        '</label>' +
        '<span class="uh-close" title="закрыть">✕</span>' +
      '</div>' +
      '<div class="uh-body">' +
        '<div class="uh-num"></div>' +
        '<div class="uh-ans">…</div>' +
        '<div class="uh-status"></div>' +
      '</div>';

    const t = panel.querySelector('.uh-toggle');
    t.checked = state.enabled;
    t.addEventListener('change', () => setEnabled(t.checked, true));

    panel.querySelector('.uh-close').addEventListener('click', () => {
      state.hidden = true;
      panel.remove();
    });

    panel.classList.toggle('uh-off', !state.enabled);
    doc.body.appendChild(panel);
    return panel;
  };

  const render = (doc, html, numLabel, statusText) => {
    const panel = ensurePanel(doc);
    if (!panel) return;
    if (numLabel !== undefined) panel.querySelector('.uh-num').textContent = numLabel || '';
    if (html !== undefined) panel.querySelector('.uh-ans').innerHTML = html;
    if (statusText !== undefined) panel.querySelector('.uh-status').textContent = statusText || '';
    panel.classList.toggle('uh-off', !state.enabled);
    const t = panel.querySelector('.uh-toggle');
    if (t && t.checked !== state.enabled) t.checked = state.enabled;
  };

  const setStatus = (doc, text) => {
    const panel = ensurePanel(doc);
    if (panel) panel.querySelector('.uh-status').textContent = text || '';
  };

  function updateToggleUI() {
    for (const d of allDocs()) {
      let panel = null;
      try { panel = d.getElementById('uchiHomeworkPanel'); } catch (e) {}
      if (!panel) continue;
      const t = panel.querySelector('.uh-toggle');
      if (t && t.checked !== state.enabled) t.checked = state.enabled;
      panel.classList.toggle('uh-off', !state.enabled);
    }
  }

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
    'textarea, [contenteditable="true"], [contenteditable=""], input:not([type])';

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
  };

  /* ============================ КНОПКА ============================ */
  const BTN_SEL =
    'button, [role="button"], input[type="submit"], input[type="button"], a.btn, .btn, ' +
    '[class*="button" i], [class*="btn" i], [data-testid*="button" i]';

  const btnText = (el) => {
    let t = '';
    try { t = (el.innerText || '').trim(); } catch (e) {}
    if (!t) t = (el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
    return t.replace(/\s+/g, ' ');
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
  // Последовательность pointer/mouse с реальными координатами кнопки:
  // из-за этого обработчики, завязанные на hover/elementFromPoint, срабатывают
  // так же, как при живом клике.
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
    // click по самой кнопке, чтобы сработала и активация формы (submit)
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

  // Отпечаток состояния: номер упражнения, кнопка (и её подмена), значения полей
  const viewSig = (doc) => {
    const btn = findContinue(doc, true);
    const vals = findFields(doc).map((el) => (el.isContentEditable ? el.textContent : el.value) || '').join('\u0001');
    return [
      exerciseNum(doc),
      btnId(btn),
      btn ? btnText(btn).slice(0, 20) : '-',
      vals.length,
      vals.slice(0, 120)
    ].join('|');
  };

  const waitForFields = async (doc, timeout) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const f = findFields(doc);
      if (f.length) return f;
      if (findContinue(doc)) return [];   // вопрос без полей — сразу кнопка
      await sleep(250);
    }
    return findFields(doc);
  };

  /* ============ клик по «Продолжить» до смены состояния ============ */
  const clickContinueUntilAdvance = async (doc) => {
    const before = viewSig(doc);
    for (let i = 0; i < 12; i++) {
      if (!state.enabled) return false;
      if (viewSig(doc) !== before) return true;

      const btn = findContinue(doc, false);
      if (!btn) {                                   // кнопка ещё не активна / перерисовалась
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
        if (!state.enabled) return false;
        if (viewSig(doc) !== before) return true;
      }
    }
    return false;
  };

  /* =========================== РЕШЕНИЕ =========================== */
  const solve = async (doc, answers) => {
    const startNum = exerciseNum(doc);
    const queue = (answers || []).slice();
    const maxSteps = Math.max(2, Math.min(8, queue.length + 1));
    let steps = 0;

    while (steps++ < maxSteps) {
      if (!state.enabled) return false;
      if (exerciseNum(doc) && exerciseNum(doc) !== startNum) return true;

      let fields = await waitForFields(doc, steps === 1 ? 9000 : 3000);
      if (!state.enabled) return false;

      if (fields.length && queue.length) {
        setStatus(doc, 'вписываю ответ…');
        await sleep(rnd(1300, 2600));            // «человеческая» пауза
        if (!state.enabled) return false;
        fields = findFields(doc);
        for (const el of fields) {
          if (!queue.length || !state.enabled) break;
          const cur = String((el.isContentEditable ? el.textContent : el.value) || '');
          if (cur.trim()) continue;              // не затираем то, что уже есть
          fillField(el, String(queue.shift()));
        }
        await sleep(rnd(350, 750));
      }

      setStatus(doc, 'жму «Продолжить»…');
      const advanced = await clickContinueUntilAdvance(doc);
      if (!state.enabled) return false;
      if (!advanced) { setStatus(doc, 'не смог нажать «Продолжить»'); return false; }

      await sleep(rnd(500, 1100));
      if (exerciseNum(doc) && exerciseNum(doc) !== startNum) return true;
      if (!queue.length && !findFields(doc).length) continue; // промежуточный экран
    }
    return true;
  };

  /* ============================ ОТВЕТЫ ============================ */
  const collectAnswers = (gen) => {
    const d = gen && gen.data && gen.data.a && gen.data.a.data;
    if (!d) return [];
    const out = [];
    if (d.inputs) {
      for (const q of Object.values(d.inputs)) out.push(...Object.values(q.answers || {}));
    } else if (d.dropdown) {
      for (const q of Object.values(d.dropdown)) out.push(...Object.values(q.answers || {}).map((a) => a.expected || a.value));
    } else if (d.variants) {
      out.push(...Object.entries(d.variants).filter(([, v]) => v.right).map(([k]) => k.toUpperCase()));
    }
    return out;
  };

  const renderAns = (gen) => {
    const d = gen && gen.data && gen.data.a && gen.data.a.data;
    if (!d) return 'Нет данных ответа';
    let html = '';
    if (d.inputs) {
      for (const q of Object.values(d.inputs))
        html += `<div class="uh-ans"><b>${q.answers ? Object.values(q.answers).join(', ') : '?'}</b></div>`;
    } else if (d.dropdown) {
      for (const q of Object.values(d.dropdown))
        html += `<div class="uh-ans"><b>${q.answers ? Object.values(q.answers).map((a) => a.expected || a.value).join(', ') : '?'}</b></div>`;
    } else if (d.variants) {
      const right = Object.entries(d.variants).filter(([, v]) => v.right);
      html = `<div class="uh-ans"><b>${right.map(([k]) => k.toUpperCase()).join(', ')}</b></div>`;
    } else {
      html = `<div class="uh-ans">формат: ${Object.keys(d).join(', ')}</div>`;
    }
    return html;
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
      return { ok: true, answers: collectAnswers(gen), html: renderAns(gen) };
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
  const tick = async () => {
    if (busy) return;

    const docs = allDocs();
    const doc = pickDoc(docs);
    if (!doc || !doc.body) return;

    if (state.hidden) return;

    const num = exerciseNum(doc);
    const numLabel = num ? 'Упр. ' + num.replace('/', ' из ') : '';

    if (!state.enabled) {
      const panel = ensurePanel(doc);
      if (panel) panel.querySelector('.uh-status').textContent = 'выключено';
      return;
    }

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
        // не долбим API на ошибках чаще раза в 10 секунд
        if (fk === lastFailFk && Date.now() - lastFetchAt < 10000) return;
        const res = await loadAnswers(uuid);
        lastFetchAt = Date.now();
        if (!state.enabled) return;
        if (!res.ok) {
          fetchKey = '';
          lastFailFk = fk;
          render(doc, res.error, numLabel, '');
          return;
        }
        fetchKey = fk;
        lastFailFk = '';
        cached = { answers: res.answers, html: res.html };
        solveFails = 0;
      }

      render(doc, cached.html, numLabel, 'подготовка…');

      const sigNow = fk + '|' + viewSig(doc);
      if (sigNow === handledSig) return;

      const ok = await solve(doc, cached.answers);
      if (!state.enabled) { handledSig = ''; setStatus(doc, 'выключено'); return; }

      if (ok) {
        handledSig = fk + '|' + viewSig(doc);
        solveFails = 0;
        setStatus(doc, '');
      } else {
        solveFails++;
        if (solveFails >= 3) {
          handledSig = fk + '|' + viewSig(doc);
          setStatus(doc, 'не получилось нажать «Продолжить» — нажми вручную');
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

  /* ===================== включение / выключение ===================== */
  function setEnabled(on, notify) {
    on = !!on;
    if (on === state.enabled) { updateToggleUI(); return; }

    state.enabled = on;
    if (on) {
      handledSig = '';
      solveFails = 0;
      state.hidden = false;
    }

    const doc = pickDoc(allDocs());
    if (doc && !state.hidden) setStatus(doc, on ? 'включено' : 'выключено');
    updateToggleUI();

    if (notify) toExt({ type: 'toggle', enabled: on });
    if (on) tick();
  }

  /* ===================== связь с расширением ===================== */
  let resolveReady = null;
  const ready = new Promise((r) => (resolveReady = r));
  const readyTimer = setTimeout(() => { if (resolveReady) resolveReady(); }, 500);

  window.addEventListener(
    'message',
    (e) => {
      if (e.source && e.source !== window) return;
      const d = e.data;
      if (!d || d.__uh !== 1 || d.dir !== 'to-page') return;

      if (d.type === 'state') {
        const on = !!d.enabled;
        if (on !== state.enabled) {
          state.enabled = on;
          if (on) { handledSig = ''; solveFails = 0; state.hidden = false; }
          const doc = pickDoc(allDocs());
          if (doc && !state.hidden) setStatus(doc, on ? 'включено' : 'выключено');
          updateToggleUI();
          if (on) tick();
        } else {
          updateToggleUI();
        }
        clearTimeout(readyTimer);
        if (resolveReady) resolveReady();
      } else if (d.type === 'show') {
        state.hidden = false;
        const doc = pickDoc(allDocs());
        if (doc) render(doc, undefined, undefined, state.enabled ? '' : 'выключено');
        tick();
      }
    },
    false
  );

  /* ============================= СТАРТ ============================= */
  toExt({ type: 'hello' });
  await ready;
  await tick();
  setInterval(tick, TICK_MS);
})();
