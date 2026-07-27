/**
 * app.js — сборка приложения: навигация, роутинг по хэшу, тема, запуск.
 *
 * Модули регистрируют себя в window.APP_MODULES (см. menu.js, loyalty.js,
 * analytics.js, settings.js). Здесь только оркестрация: какой render()
 * вызвать и куда отрисовать. Добавить пятый раздел = добавить файл и
 * вписать его id в ORDER.
 */
(function (global) {
  'use strict';

  var el = UI.el;

  var ORDER = ['menu', 'loyalty', 'analytics', 'settings'];
  var THEME_KEY = 'ui_theme';   // не бизнес-данные — намеренно вне четырёх ключей хранилища

  var refs = {};
  var currentRoute = null;

  /* ────────────────────────────── тема ──────────────────────────── */

  function readTheme() {
    try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch (err) { return 'auto'; }
  }

  function applyTheme(theme) {
    if (theme === 'auto') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
    try { localStorage.setItem(THEME_KEY, theme); } catch (err) { /* приватный режим */ }

    if (refs.themeButton) {
      var label = { auto: 'Тема: авто', light: 'Тема: светлая', dark: 'Тема: тёмная' }[theme];
      refs.themeButton.setAttribute('title', label);
      refs.themeButton.setAttribute('aria-label', label);
      UI.clear(refs.themeButton).appendChild(UI.icon(
        theme === 'dark'
          ? '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'
          : '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.5 1.5M17.6 17.6l1.5 1.5M19.1 4.9l-1.5 1.5M6.4 17.6l-1.5 1.5"/>',
        18
      ));
    }
  }

  function cycleTheme() {
    var next = { auto: 'light', light: 'dark', dark: 'auto' }[readTheme()] || 'auto';
    applyTheme(next);
  }

  /* ──────────────────────────── навигация ───────────────────────── */

  function modules() {
    return ORDER
      .map(function (id) { return (global.APP_MODULES || {})[id]; })
      .filter(Boolean);
  }

  function buildNav(variant) {
    var nav = el('nav', {
      class: variant === 'side' ? 'nav' : 'tabbar__nav',
      'aria-label': 'Разделы'
    });

    modules().forEach(function (module) {
      nav.appendChild(el('a', {
        class: variant === 'side' ? 'nav__item' : 'tabbar__item',
        href: '#/' + module.id,
        dataset: { route: module.id }
      }, [
        UI.icon(module.icon, variant === 'side' ? 18 : 20),
        el('span', { text: module.title })
      ]));
    });

    return nav;
  }

  function markActive(routeId) {
    var links = document.querySelectorAll('[data-route]');
    Array.prototype.forEach.call(links, function (link) {
      var active = link.dataset.route === routeId;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  /* ──────────────────────────── роутинг ─────────────────────────── */

  function routeFromHash() {
    var id = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return (global.APP_MODULES || {})[id] ? id : ORDER[0];
  }

  function navigate() {
    var routeId = routeFromHash();
    var module = global.APP_MODULES[routeId];
    currentRoute = routeId;

    markActive(routeId);
    if (refs.pageName) refs.pageName.textContent = module.title;
    document.title = module.title + ' · ' + (refs.venueName ? refs.venueName.textContent : 'Панель ресторана');

    var view = refs.view;
    view.setAttribute('aria-busy', 'true');

    Promise.resolve()
      .then(function () { return module.render(view); })
      .then(function () {
        view.setAttribute('aria-busy', 'false');
        view.scrollTop = 0;
        if (global.scrollTo) global.scrollTo(0, 0);
      })
      .catch(function (err) {
        console.error('[app] ошибка рендера раздела "' + routeId + '":', err);
        view.setAttribute('aria-busy', 'false');
        UI.clear(view).appendChild(el('div', { class: 'card' }, [
          el('h2', { class: 'card__title', text: 'Не удалось открыть раздел' }),
          el('p', { class: 'card__note', text: err && err.message ? err.message : String(err) }),
          el('button', {
            class: 'btn btn--primary', type: 'button',
            onclick: function () { navigate(); }
          }, 'Повторить')
        ]));
      });
  }

  /* ─────────────────────────── каркас страницы ──────────────────── */

  function buildShell(meta) {
    var app = document.getElementById('app');

    refs.venueName = el('span', { class: 'brand__name', text: meta.name });
    refs.pageName = el('span', { class: 'topbar__page' });
    refs.view = el('div', { class: 'view', id: 'view' });
    refs.themeButton = el('button', { class: 'icon-btn', type: 'button', onclick: cycleTheme });

    var sidebar = el('aside', { class: 'sidebar' }, [
      el('div', { class: 'brand' }, [
        el('span', { class: 'brand__mark', text: initials(meta.name) }),
        el('span', { class: 'brand__text' }, [
          refs.venueName,
          el('span', { class: 'brand__sub', text: 'панель управления' })
        ])
      ]),
      buildNav('side'),
      el('div', { class: 'sidebar__foot' }, [
        el('span', { text: 'Данные: localStorage' })
      ])
    ]);

    var main = el('main', { class: 'main' }, [
      el('header', { class: 'topbar' }, [
        el('div', { class: 'topbar__left' }, [
          el('span', { class: 'topbar__venue', text: meta.name }),
          refs.pageName
        ]),
        el('div', { class: 'topbar__right' }, [refs.themeButton])
      ]),
      refs.view
    ]);

    var tabbar = el('div', { class: 'tabbar' }, [buildNav('tab')]);

    UI.clear(app);
    UI.append(app, [sidebar, main, tabbar]);
  }

  function initials(name) {
    // Кавычки и знаки препинания в названии не должны попадать в монограмму.
    var words = String(name || '?')
      .replace(/[^0-9A-Za-zА-Яа-яЁё\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2);
    return words.map(function (word) { return word.charAt(0).toUpperCase(); }).join('') || '?';
  }

  function updateMeta(meta) {
    UI.setCurrency(meta.currency);
    if (refs.venueName) refs.venueName.textContent = meta.name;
    var brandMark = document.querySelector('.brand__mark');
    if (brandMark) brandMark.textContent = initials(meta.name);
    var venue = document.querySelector('.topbar__venue');
    if (venue) venue.textContent = meta.name;
  }

  /* ────────────────────────────── старт ─────────────────────────── */

  /**
   * Страница может быть встроена в чужую обёртку без метатега viewport —
   * тогда телефон отрисует её в «десктопной» ширине и всё будет мелким.
   */
  function ensureViewportMeta() {
    if (document.querySelector('meta[name="viewport"]')) return;
    var meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
    document.head.appendChild(meta);
  }

  /** Данные не сохраняются — сказать об этом один раз, но заметно. */
  function buildStorageWarning() {
    var bar = el('div', { class: 'warning-bar', role: 'status' }, [
      el('span', { class: 'warning-bar__text' },
        'Браузер запретил сохранение — данные пропадут при перезагрузке. ' +
        'Так бывает, когда файл открыт прямо с диска или в приватном окне.'),
      el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': 'Скрыть предупреждение',
        onclick: function () { bar.remove(); }
      }, [UI.icon('<path d="M18 6 6 18M6 6l12 12"/>', 16)])
    ]);
    return bar;
  }

  function start() {
    ensureViewportMeta();
    applyTheme(readTheme());

    Store.init()
      .then(function (meta) {
        UI.setCurrency(meta.currency);
        buildShell(meta);
        applyTheme(readTheme());

        if (!Store.isPersistent()) {
          refs.view.parentNode.insertBefore(buildStorageWarning(), refs.view);
        }

        global.addEventListener('hashchange', navigate);
        document.addEventListener('meta:changed', function (event) {
          updateMeta(event.detail);
          if (refs.pageName) {
            document.title = refs.pageName.textContent + ' · ' + event.detail.name;
          }
        });

        // Данные изменились в другой вкладке — перерисуем текущий раздел.
        global.addEventListener('storage', function (event) {
          if (!event.key || Object.keys(Store.KEYS).every(function (name) {
            return Store.KEYS[name] !== event.key;
          })) return;
          navigate();
        });

        navigate();
      })
      .catch(function (err) {
        console.error('[app] не удалось запуститься:', err);
        document.getElementById('app').appendChild(el('div', { class: 'fatal' }, [
          el('h1', {}, 'Ошибка запуска'),
          el('p', {}, err && err.message ? err.message : String(err))
        ]));
      });
  }

  global.App = { start: start, navigate: navigate, get route() { return currentRoute; } };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window);
