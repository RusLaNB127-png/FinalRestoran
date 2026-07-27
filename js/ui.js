/**
 * ui.js — общие UI-примитивы: создание DOM, форматирование, модалки, тосты.
 * Никакой бизнес-логики: только то, чем пользуются все модули.
 *
 * Всё, что приходит от пользователя, вставляется через textContent —
 * innerHTML для пользовательских строк не используется нигде.
 */
(function (global) {
  'use strict';

  /* ─────────────────────── создание элементов ───────────────────── */

  /**
   * el('div', { class: 'card', onclick: fn }, [child, 'текст'])
   * Ключи: class/className, dataset, style (объект), on* — обработчики,
   * html — сырой HTML (только для собственных иконок), остальное — атрибуты.
   */
  function el(tag, props, children) {
    var node = document.createElement(tag);

    Object.keys(props || {}).forEach(function (key) {
      var value = props[key];
      if (value === null || value === undefined || value === false) return;

      if (key === 'class' || key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = value;
      } else if (key === 'html') {
        node.innerHTML = value;
      } else if (key === 'dataset') {
        Object.keys(value).forEach(function (k) { node.dataset[k] = value[k]; });
      } else if (key === 'style' && typeof value === 'object') {
        Object.keys(value).forEach(function (k) { node.style[k] = value[k]; });
      } else if (key.slice(0, 2) === 'on' && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, value);
      }
    });

    append(node, children);
    return node;
  }

  function append(parent, children) {
    if (children === null || children === undefined || children === false) return parent;
    if (Array.isArray(children)) {
      children.forEach(function (child) { append(parent, child); });
      return parent;
    }
    parent.appendChild(
      children instanceof Node ? children : document.createTextNode(String(children))
    );
    return parent;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function svgIcon(pathData, size) {
    var span = el('span', { class: 'icon', 'aria-hidden': 'true' });
    span.innerHTML =
      '<svg viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) +
      '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
      'stroke-linejoin="round">' + pathData + '</svg>';
    return span;
  }

  /* ─────────────────────────── форматирование ───────────────────── */

  var currency = '₽';
  function setCurrency(value) { currency = value || '₽'; }

  function money(value) {
    var number = Number(value) || 0;
    var rounded = Math.round(number * 100) / 100;
    var text = rounded % 1 === 0
      ? String(Math.round(rounded))
      : rounded.toFixed(2).replace('.', ',');
    return spaceThousands(text) + ' ' + currency;
  }

  function num(value) {
    return spaceThousands(String(Math.round(Number(value) || 0)));
  }

  function spaceThousands(text) {
    var parts = String(text).split(',');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return parts.join(',');
  }

  /** 79161234567 -> +7 (916) 123-45-67 */
  function phone(digits) {
    var d = String(digits || '').replace(/\D+/g, '');
    if (d.length === 11 && (d.charAt(0) === '7' || d.charAt(0) === '8')) {
      return '+7 (' + d.slice(1, 4) + ') ' + d.slice(4, 7) + '-' + d.slice(7, 9) + '-' + d.slice(9, 11);
    }
    return d ? '+' + d : '—';
  }

  function dateTime(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function dateShort(input) {
    var date = input instanceof Date ? input : new Date(input);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
  }

  function plural(count, one, few, many) {
    var n = Math.abs(Math.round(count)) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 > 1 && n1 < 5) return few;
    if (n1 === 1) return one;
    return many;
  }

  /* ──────────────────────────── тосты ───────────────────────────── */

  function toast(message, kind) {
    var root = document.getElementById('toast-root');
    if (!root) return;

    var node = el('div', { class: 'toast toast--' + (kind || 'info'), role: 'status' }, [
      el('span', { class: 'toast__text', text: message })
    ]);
    root.appendChild(node);

    setTimeout(function () { node.classList.add('is-leaving'); }, 3200);
    setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 3600);
  }

  /* ──────────────────────────── модалки ─────────────────────────── */

  var openModals = [];

  /**
   * modal({ title, body: Node, actions: [{ label, kind, onClick }], size })
   * onClick получает { close }. Возврат true из onClick не требуется —
   * закрытие всегда явное через close().
   */
  function modal(options) {
    var root = document.getElementById('modal-root');
    var previousFocus = document.activeElement;

    var overlay = el('div', { class: 'modal-overlay' });
    var box = el('div', {
      class: 'modal' + (options.size === 'lg' ? ' modal--lg' : ''),
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': options.title || 'Диалог'
    });

    function close() {
      overlay.classList.add('is-leaving');
      setTimeout(function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }, 140);
      document.removeEventListener('keydown', onKeydown);
      openModals = openModals.filter(function (m) { return m !== close; });
      if (!openModals.length) document.body.classList.remove('is-modal-open');
      if (previousFocus && previousFocus.focus) previousFocus.focus();
    }

    function onKeydown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    }

    box.appendChild(el('div', { class: 'modal__head' }, [
      el('h2', { class: 'modal__title', text: options.title || '' }),
      el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': 'Закрыть', onclick: close
      }, [svgIcon('<path d="M18 6 6 18M6 6l12 12"/>', 18)])
    ]));

    var body = el('div', { class: 'modal__body' });
    append(body, options.body);
    box.appendChild(body);

    if (options.actions && options.actions.length) {
      var foot = el('div', { class: 'modal__foot' });
      options.actions.forEach(function (action) {
        foot.appendChild(el('button', {
          class: 'btn btn--' + (action.kind || 'ghost'),
          type: action.type || 'button',
          onclick: function () { action.onClick ? action.onClick({ close: close }) : close(); }
        }, action.label));
      });
      box.appendChild(foot);
    }

    overlay.appendChild(box);
    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) close();
    });

    root.appendChild(overlay);
    document.addEventListener('keydown', onKeydown);
    document.body.classList.add('is-modal-open');
    openModals.push(close);

    var autofocus = box.querySelector('[data-autofocus]') ||
      box.querySelector('input, select, textarea, button');
    if (autofocus) setTimeout(function () { autofocus.focus(); }, 30);

    return { close: close, box: box, body: body };
  }

  /** Подтверждение действия. Возвращает Promise<boolean>. */
  function confirm(options) {
    return new Promise(function (resolve) {
      var answered = false;
      var dialog = modal({
        title: options.title || 'Подтвердите действие',
        body: el('p', { class: 'modal__text', text: options.text || '' }),
        actions: [
          {
            label: options.cancelLabel || 'Отмена',
            kind: 'ghost',
            onClick: function (ctx) { answered = true; ctx.close(); resolve(false); }
          },
          {
            label: options.confirmLabel || 'Удалить',
            kind: options.danger === false ? 'primary' : 'danger',
            onClick: function (ctx) { answered = true; ctx.close(); resolve(true); }
          }
        ]
      });

      // закрытие крестиком/Esc/кликом по фону = отказ
      var observer = new MutationObserver(function () {
        if (!document.body.contains(dialog.box) && !answered) {
          answered = true;
          observer.disconnect();
          resolve(false);
        }
      });
      observer.observe(document.getElementById('modal-root'), { childList: true, subtree: true });
    });
  }

  /* ──────────────────────── формы и состояния ───────────────────── */

  /**
   * field({ label, name, value, type, options, hint, required })
   * Возвращает обёртку <label>; сам input доступен через .input.
   */
  function field(config) {
    var input;
    var id = 'f_' + Math.random().toString(36).slice(2, 8);

    if (config.type === 'select') {
      input = el('select', { class: 'input', id: id, name: config.name });
      (config.options || []).forEach(function (option) {
        var value = typeof option === 'string' ? option : option.value;
        var label = typeof option === 'string' ? option : option.label;
        input.appendChild(el('option', { value: value, selected: value === config.value }, label));
      });
    } else if (config.type === 'textarea') {
      input = el('textarea', { class: 'input', id: id, name: config.name, rows: config.rows || 3 });
      input.value = config.value == null ? '' : config.value;
    } else {
      input = el('input', {
        class: 'input',
        id: id,
        name: config.name,
        type: config.type || 'text',
        inputmode: config.inputmode,
        placeholder: config.placeholder,
        min: config.min,
        max: config.max,
        step: config.step,
        list: config.list,
        autocomplete: config.autocomplete || 'off'
      });
      input.value = config.value == null ? '' : config.value;
    }

    if (config.autofocus) input.setAttribute('data-autofocus', '');
    if (config.required) input.required = true;

    var wrap = el('div', { class: 'field' }, [
      el('label', { class: 'field__label', for: id }, config.label),
      input,
      config.hint ? el('div', { class: 'field__hint', text: config.hint }) : null
    ]);
    wrap.input = input;
    return wrap;
  }

  function empty(options) {
    return el('div', { class: 'empty' }, [
      options.icon ? svgIcon(options.icon, 32) : null,
      el('p', { class: 'empty__title', text: options.title || 'Пока пусто' }),
      options.text ? el('p', { class: 'empty__text', text: options.text }) : null,
      options.action || null
    ]);
  }

  function pageHead(title, subtitle, actions) {
    return el('div', { class: 'page-head' }, [
      el('div', {}, [
        el('h1', { class: 'page-title', text: title }),
        subtitle ? el('p', { class: 'page-sub', text: subtitle }) : null
      ]),
      actions ? el('div', { class: 'page-head__actions' }, actions) : null
    ]);
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      var self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait || 200);
    };
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'application/json') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = el('a', { href: url, download: filename });
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  global.UI = {
    el: el,
    append: append,
    clear: clear,
    icon: svgIcon,
    money: money,
    num: num,
    phone: phone,
    dateTime: dateTime,
    dateShort: dateShort,
    plural: plural,
    setCurrency: setCurrency,
    toast: toast,
    modal: modal,
    confirm: confirm,
    field: field,
    empty: empty,
    pageHead: pageHead,
    debounce: debounce,
    download: download
  };
})(window);
