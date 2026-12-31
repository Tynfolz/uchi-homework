// Service worker (Chrome) / event page (Firefox, Zen): хранит состояние,
// рисует бейдж ON/OFF на иконке.

const api = globalThis.browser ?? globalThis.chrome;
const DEFAULTS = { enabled: true };

async function paintBadge() {
  const { enabled } = await api.storage.local.get(DEFAULTS);
  try {
    await api.action.setBadgeText({ text: enabled ? 'ON' : 'OFF' });
    await api.action.setBadgeBackgroundColor({ color: enabled ? '#2e9e4f' : '#9aa0a6' });
  } catch (e) {
    // бейдж недоступен — не критично
  }
}

api.runtime.onInstalled.addListener(async () => {
  const cur = await api.storage.local.get(DEFAULTS);
  await api.storage.local.set(cur); // проставляем значения по умолчанию один раз
  paintBadge();
});

api.runtime.onStartup.addListener(paintBadge);

api.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) paintBadge();
});

paintBadge();
