# UchiHomework

<p align="center">
  <img src="assets/banner.png" alt="UchiHomework — панель ответов и автозаполнение заданий на uchi.ru" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Tynfolz/uchi-homework"><img src="https://img.shields.io/github/stars/Tynfolz/uchi-homework?style=flat-square&color=4a90d9" alt="Stars"></a>
  <a href="https://github.com/Tynfolz/uchi-homework/releases/latest"><img src="https://img.shields.io/github/v/release/Tynfolz/uchi-homework?style=flat-square&color=2e9e4f" alt="Release"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4a90d9?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3">
  <img src="https://img.shields.io/badge/userscript-Tampermonkey-2e9e4f?style=flat-square" alt="Userscript">
  <img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT">
</p>

<p align="center">
  Панель ответов и автозаполнение заданий на <b>uchi.ru</b> — расширение для Chrome, userscript и консольный скрипт.
</p>

---

## Что это

**UchiHomework** открывает на странице задания панель с готовыми ответами и автоматически
заполняет их в форму. Работает с текстовыми полями, `<select>`, вариантами ответа
(А/Б/В, radio/checkbox), умеет проходить промежуточные экраны и нажимать «Продолжить».

Три варианта на выбор:

| Вариант | Где запускать | Что умеет |
| --- | --- | --- |
| 🧩 **Расширение Chrome** | `chrome://extensions` → Load unpacked | панель на странице, тумблер ON/OFF, автозаполнение и автоклик |
| 🐵 **Userscript** | Tampermonkey / Violentmonkey | то же самое плюс `<select>`, radio/checkbox и варианты А/Б/В |
| ⌨️ **Консольный скрипт** | DevTools → Console на странице задания | быстрый запуск без установки |

## Возможности

- **Панель ответов** прямо на странице: номер упражнения, ответы, статус выполнения.
- **Автозаполнение** полей с «человеческими» паузами, не затирает уже введённое.
- **Умный клик по «Продолжить»** — полная цепочка `pointer*`/`mouse*`-событий с реальными
  координатами кнопки, плюс запасные варианты (`click()`, Enter/Space, клик по родителю).
- **Работа во вложенных iframe и Shadow DOM** — обход документов и глубокий поиск элементов.
- **Переключение ON/OFF** в попапе расширения и прямо на странице. Состояние хранится
  в `chrome.storage.local` и синхронизируется между вкладками.
- **Бейдж ON/OFF** на иконке расширения.

## Установка

### 1. Расширение для Chrome

> Нужен Chrome **111+** (content scripts в `MAIN`-мире).

1. Скачай готовый архив из [**Releases**](https://github.com/Tynfolz/uchi-homework/releases/latest)
   (`uchi-homework-extension-v3.0.0.zip`) и распакуй — или **Code → Download ZIP** всего репозитория.
2. Открой `chrome://extensions/`.
3. Включи **Режим разработчика** справа сверху.
4. Нажми **Загрузить распакованное расширение** и выбери **корневую папку** репозитория
   (ту, где лежит `manifest.json`).
5. Открой `uchi.ru` → страницу задания (в адресе есть `homeworks/student/player/<uuid>`).
6. В правом верхнем углу страницы появится панель **Ответы**, а на иконке расширения — бейдж `ON`.

### 2. Userscript (Tampermonkey)

1. Установи [Tampermonkey](https://www.tampermonkey.net/) или Violentmonkey.
2. Открой [`uchi-homework.user.js`](uchi-homework.user.js), нажми **Raw**.
3. Подтверди установку в Tampermonkey и обнови страницу задания.

### 3. Консольный скрипт

1. Открой страницу задания на `uchi.ru`.
2. `F12` → вкладка **Console**.
3. Скопируй содержимое [`console/uchi-homework.console.js`](console/uchi-homework.console.js)
   и вставь в консоль.
4. Если Chrome блокирует вставку — набери `allow pasting` и нажми Enter, затем вставь снова.

## Как это выглядит

```
┌─────────────────────────────────────┐
│ Ответы                         ✕   │
│ Упр. 3 из 8                         │
│ ┌─────────────────────────────────┐ │
│ │ 42                              │ │
│ └─────────────────────────────────┘ │
│ вписываю ответ…                     │
└─────────────────────────────────────┘
```

Попап расширения — «пульт»: большой тумблер автозаполнения и кнопка
«Показать панель на странице», если панель закрыли крестиком.

## Как это работает

```
┌──────────────┐   postMessage   ┌───────────────┐   chrome.storage   ┌──────────────┐
│  solver.js   │ ──────────────► │  bridge.js    │ ◄────────────────► │  background  │
│  MAIN world  │ ◄────────────── │  isolated     │                    │  + popup     │
└──────┬───────┘   ON/OFF/show   └───────────────┘                    └──────────────┘
       │ fetch с куками пользователя
       ▼
https://uchi.ru/exercises/api/v1/students/gateway_sessions/<uuid>
```

- `content/solver.js` запускается в `world: "MAIN"` — в контексте страницы. Поэтому `fetch`
  к API идёт с обычными куками пользователя, а DOM-события видит фреймворк сайта.
- В MAIN-мире нет `chrome.*` API, поэтому `content/bridge.js` (обычный изолированный
  контент-скрипт) принимает `window.postMessage`, пишет состояние в `chrome.storage`
  и присылает изменения обратно.
- `background.js` — service worker: хранит состояние и рисует бейдж `ON`/`OFF`.
- `popup/` — попап с тумблером и кнопкой возврата панели.

## Структура репозитория

```
uchi-homework/
├─ manifest.json                  MV3-манифест расширения
├─ background.js                  service worker: состояние + бейдж ON/OFF
├─ content/
│  ├─ bridge.js                   изолированный мир: chrome.storage ↔ страница
│  └─ solver.js                   MAIN-мир: логика решения
├─ popup/                         попап расширения
├─ icons/                         иконки 16/32/48/128
├─ uchi-homework.user.js          userscript (Tampermonkey/Violentmonkey)
├─ console/
│  └─ uchi-homework.console.js    версия для вставки в DevTools Console
└─ assets/
   └─ banner.png                  баннер репозитория
```

## Настройки

В начале `content/solver.js` (и userscript-версии):

```js
const TICK_MS = 800;   // период проверки состояния страницы
```

- **ON/OFF** — попап расширения, бейдж на иконке и тумблер на самой панели.
- **Скрыть панель** — крестик на панели; вернуть — кнопкой в попапе расширения.
- Ответы кэшируются по `uuid` задания и номеру упражнения, поэтому API не дёргается лишний раз.

## Ограничения

- Расширение работает только на `https://uchi.ru/*`.
- Нужен вход в аккаунт: ответы запрашиваются тем же запросом, что и сайт.
- Вёрстка Учи.ру может меняться — тогда селекторы и кнопки придётся обновить.
- Если панель не появилась — обнови вкладку: контент-скрипты переинжектируются при загрузке.
- Консольный вариант нельзя вставить, пока Chrome показывает предупреждение о self-XSS —
  набери `allow pasting` вручную.

> ⚠️ **Дисклеймер.** Проект не связан с Учи.ру и создан в образовательных целях.
> Автоматическое решение заданий может нарушать правила сервиса — используй на свой
> страх и риск. Автор не несёт ответственности за последствия.

## Лицензия

[MIT](LICENSE) © 2026 [Tynfolz](https://github.com/Tynfolz)
