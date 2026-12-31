// Попап: единственный «пульт» расширения.

const api = globalThis.browser ?? globalThis.chrome;
const toggle = document.getElementById('toggle');
const dot = document.getElementById('dot');
const sub = document.getElementById('sub');
const hint = document.getElementById('hint');
const showBtn = document.getElementById('showPanel');

const paint = (on) => {
  dot.classList.toggle('on', on);
  sub.textContent = on ? 'включено' : 'выключено';
};

const getTab = async () => {
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    return tab || null;
  } catch (e) {
    return null;
  }
};

const isOnSite = (tab) => /^https:\/\/uchi\.ru\//i.test((tab && tab.url) || '');

(async () => {
  const { enabled } = await api.storage.local.get({ enabled: true });
  toggle.checked = !!enabled;
  paint(!!enabled);

  const tab = await getTab();
  if (isOnSite(tab)) {
    hint.textContent = 'Страница uchi.ru открыта — панель ответов уже на ней.';
    showBtn.hidden = false;
  } else {
    hint.textContent = 'Открой uchi.ru и страницу задания — там появится панель ответов.';
  }
})();

toggle.addEventListener('change', async () => {
  const on = toggle.checked;
  paint(on);
  await api.storage.local.set({ enabled: on });
});

showBtn.addEventListener('click', async () => {
  const tab = await getTab();
  if (!tab || tab.id == null) return;
  try {
    await api.tabs.sendMessage(tab.id, { type: 'showPanel' });
    window.close();
  } catch (e) {
    hint.textContent = 'Обнови вкладку uchi.ru и попробуй снова.';
  }
});
