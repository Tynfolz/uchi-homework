// Service worker: хранит состояние, рисует бейдж ON/OFF на иконке.

const DEFAULTS = { enabled: true };

async function paintBadge() {
  const { enabled } = await chrome.storage.local.get(DEFAULTS);
  try {
    await chrome.action.setBadgeText({ text: enabled ? 'ON' : 'OFF' });
    await chrome.action.setBadgeBackgroundColor({ color: enabled ? '#2e9e4f' : '#9aa0a6' });
  } catch (e) {
    // бейдж недоступен — не критично
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const cur = await chrome.storage.local.get(DEFAULTS);
  await chrome.storage.local.set(cur); // проставляем значения по умолчанию один раз
  paintBadge();
});

chrome.runtime.onStartup.addListener(paintBadge);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) paintBadge();
});

paintBadge();
