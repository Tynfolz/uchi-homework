// Мост между страницей (MAIN world) и расширением (chrome.storage).
// В MAIN-мире нет chrome.* API, поэтому общаемся через window.postMessage.

const ORIGIN = location.origin;
const DEFAULTS = { enabled: true };

const toPage = (msg) => {
  try {
    window.postMessage(Object.assign({ __uh: 1, dir: 'to-page' }, msg), ORIGIN);
  } catch (e) {}
};

const pushState = async () => {
  const { enabled } = await chrome.storage.local.get(DEFAULTS);
  toPage({ type: 'state', enabled: !!enabled });
};

window.addEventListener(
  'message',
  (e) => {
    if (e.source && e.source !== window) return;
    const d = e.data;
    if (!d || d.__uh !== 1 || d.dir !== 'to-ext') return;

    if (d.type === 'toggle') {
      chrome.storage.local.set({ enabled: !!d.enabled });
    } else if (d.type === 'hello') {
      pushState();
    }
  },
  false
);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) {
    toPage({ type: 'state', enabled: !!changes.enabled.newValue });
  }
});

// Кнопка «Показать панель» в попапе
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'showPanel') toPage({ type: 'show' });
});

pushState();
