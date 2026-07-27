/**
 * settings.js — модуль «Настройки».
 *
 * Название ресторана и параметры лояльности, экспорт всех данных в JSON,
 * импорт JSON обратно (тот же формат — будущий контракт с бэкендом),
 * обслуживание хранилища.
 *
 * Точка входа — renderSettings(container).
 */
(function (global) {
  'use strict';

  var el = UI.el;

  var ICONS = {
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.9 19a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 5 8.9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 8 5-5 5 5"/><path d="M12 3v12"/>'
  };

  /* ──────────────────────────── точка входа ─────────────────────── */

  function renderSettings(container) {
    return Promise.all([Store.meta.get(), Store.inspect()]).then(function (result) {
      var meta = result[0];
      var report = result[1];

      UI.clear(container);
      container.appendChild(UI.pageHead(
        'Настройки',
        'Заведение ' + meta.id + (meta.chainId ? ' · сеть ' + meta.chainId : '')
      ));

      container.appendChild(el('div', { class: 'settings-grid' }, [
        buildVenueCard(container, meta),
        buildTransferCard(container)
      ]));

      container.appendChild(buildStorageCard(container, report));
    });
  }

  function refresh(container) { return renderSettings(container); }

  /* ─────────────────────── заведение и лояльность ───────────────── */

  function buildVenueCard(container, meta) {
    var nameField = UI.field({
      label: 'Название ресторана', name: 'name', value: meta.name,
      placeholder: 'Мой ресторан', required: true
    });
    var currencyField = UI.field({
      label: 'Валюта', name: 'currency', value: meta.currency,
      placeholder: '₽', hint: 'Символ, который подставляется во все суммы'
    });
    var rateField = UI.field({
      label: 'Начисление бонусов, %', name: 'bonusRate', type: 'number',
      min: '0', max: '100', step: '0.5', inputmode: 'decimal', value: meta.bonusRate,
      hint: 'Процент от чека, который гость получает бонусами при заказе'
    });
    var idField = UI.field({
      label: 'ID заведения', name: 'id', value: meta.id,
      hint: 'Пригодится при переходе на сеть: у каждого заведения свой id'
    });

    var errorBox = el('div', { class: 'form-error', hidden: true });

    return el('section', { class: 'card' }, [
      el('div', { class: 'card__head' }, [
        el('h2', { class: 'card__title' }, [UI.icon(ICONS.settings, 18), 'Заведение'])
      ]),
      el('div', { class: 'form' }, [
        errorBox,
        nameField,
        el('div', { class: 'form-row' }, [currencyField, rateField]),
        idField,
        el('div', { class: 'form-actions' }, [
          el('button', {
            class: 'btn btn--primary', type: 'button',
            onclick: function () {
              Store.meta.update({
                name: nameField.input.value,
                currency: currencyField.input.value.trim() || '₽',
                bonusRate: rateField.input.value,
                id: idField.input.value.trim() || meta.id
              }).then(function (saved) {
                Store.events.log('settings.update', { name: saved.name });
                UI.setCurrency(saved.currency);
                document.dispatchEvent(new CustomEvent('meta:changed', { detail: saved }));
                UI.toast('Настройки сохранены', 'ok');
                return refresh(container);
              }).catch(function (err) {
                errorBox.textContent = err.message;
                errorBox.hidden = false;
              });
            }
          }, 'Сохранить')
        ])
      ])
    ]);
  }

  /* ────────────────────────── экспорт / импорт ──────────────────── */

  function buildTransferCard(container) {
    var fileInput = el('input', {
      type: 'file', accept: 'application/json,.json', class: 'visually-hidden',
      onchange: function (event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          openImportDialog(container, String(reader.result), file.name);
          fileInput.value = '';
        };
        reader.onerror = function () {
          UI.toast('Не удалось прочитать файл', 'error');
          fileInput.value = '';
        };
        reader.readAsText(file);
      }
    });

    return el('section', { class: 'card' }, [
      el('div', { class: 'card__head' }, [
        el('h2', { class: 'card__title' }, [UI.icon(ICONS.download, 18), 'Перенос данных'])
      ]),
      el('p', { class: 'card__note' },
        'Выгрузка содержит все четыре ключа хранилища как есть: restaurant_meta, ' +
        'menu_items, loyalty_customers, analytics_events. Тот же JSON принимает импорт — ' +
        'это и есть будущий контракт обмена с бэкендом.'),
      el('div', { class: 'btn-row' }, [
        el('button', {
          class: 'btn btn--primary', type: 'button', onclick: exportData
        }, [UI.icon(ICONS.download, 16), 'Экспорт в JSON']),
        el('button', {
          class: 'btn btn--soft', type: 'button',
          onclick: function () { fileInput.click(); }
        }, [UI.icon(ICONS.upload, 16), 'Импорт из файла']),
        el('button', {
          class: 'btn btn--ghost', type: 'button',
          onclick: function () { openImportDialog(container, '', null); }
        }, 'Вставить JSON'),
        fileInput
      ])
    ]);
  }

  function exportData() {
    Store.exportAll().then(function (dump) {
      var stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      var slug = String(dump.restaurant_meta.name || 'restaurant')
        .toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').replace(/^-|-$/g, '') || 'restaurant';

      UI.download(slug + '-' + stamp + '.json', JSON.stringify(dump, null, 2));
      UI.toast(
        'Выгружено: ' + dump.menu_items.length + ' блюд, ' +
        dump.loyalty_customers.length + ' гостей, ' +
        dump.analytics_events.length + ' событий',
        'ok'
      );
    }).catch(function (err) { UI.toast(err.message, 'error'); });
  }

  function openImportDialog(container, initialText, fileName) {
    var textarea = el('textarea', {
      class: 'input input--code', rows: 10, spellcheck: 'false',
      placeholder: '{\n  "restaurant_meta": { ... },\n  "menu_items": [ ... ]\n}'
    });
    textarea.value = initialText || '';

    var modeSelect = UI.field({
      label: 'Режим импорта', name: 'mode', type: 'select', value: 'replace',
      options: [
        { value: 'replace', label: 'Заменить — текущие данные будут перезаписаны' },
        { value: 'merge', label: 'Дополнить — записи объединяются по id' }
      ]
    });

    var errorBox = el('div', { class: 'form-error', hidden: true });
    var preview = el('div', { class: 'import-preview muted' });

    function analyse() {
      errorBox.hidden = true;
      UI.clear(preview);
      var raw = textarea.value.trim();
      if (!raw) return null;

      try {
        var parsed = JSON.parse(raw);
        UI.append(preview, [
          el('span', { text: 'Блюд: ' + count(parsed.menu_items) }),
          el('span', { text: 'Гостей: ' + count(parsed.loyalty_customers) }),
          el('span', { text: 'Событий: ' + count(parsed.analytics_events) }),
          el('span', { text: 'Название: ' + ((parsed.restaurant_meta && parsed.restaurant_meta.name) || '—') })
        ]);
        return parsed;
      } catch (err) {
        errorBox.textContent = 'JSON не разбирается: ' + err.message;
        errorBox.hidden = false;
        return null;
      }
    }

    function count(value) { return Array.isArray(value) ? value.length : 0; }

    textarea.addEventListener('input', UI.debounce(analyse, 300));

    UI.modal({
      title: fileName ? 'Импорт из ' + fileName : 'Импорт данных',
      size: 'lg',
      body: el('div', { class: 'form' }, [errorBox, textarea, preview, modeSelect]),
      actions: [
        { label: 'Отмена', kind: 'ghost' },
        {
          label: 'Импортировать',
          kind: 'primary',
          onClick: function (ctx) {
            var parsed = analyse();
            if (!parsed) {
              if (errorBox.hidden) {
                errorBox.textContent = 'Вставьте JSON с выгрузкой.';
                errorBox.hidden = false;
              }
              return;
            }

            var merge = modeSelect.input.value === 'merge';
            Store.importAll(parsed, { merge: merge })
              .then(function (result) {
                ctx.close();
                UI.toast('Импортировано: ' + result.keys.join(', '), 'ok');
                return Store.meta.get();
              })
              .then(function (meta) {
                UI.setCurrency(meta.currency);
                document.dispatchEvent(new CustomEvent('meta:changed', { detail: meta }));
                return refresh(container);
              })
              .catch(function (err) {
                errorBox.textContent = err.message;
                errorBox.hidden = false;
              });
          }
        }
      ]
    });

    if (initialText) analyse();
  }

  /* ──────────────────────── состояние хранилища ─────────────────── */

  function buildStorageCard(container, report) {
    var rows = el('div', { class: 'storage-rows' });

    report.rows.forEach(function (row) {
      var records = '—';
      if (row.kind === 'list') {
        records = row.records + ' ' + UI.plural(row.records, 'запись', 'записи', 'записей');
      } else if (row.kind === 'object') {
        records = row.records + ' ' + UI.plural(row.records, 'поле', 'поля', 'полей');
      } else if (row.kind === 'broken') {
        records = 'повреждено';
      }

      rows.appendChild(el('div', { class: 'storage-row' }, [
        el('code', { class: 'storage-row__key', text: row.key }),
        el('span', { class: 'storage-row__count', text: records }),
        el('span', { class: 'storage-row__size muted', text: formatBytes(row.bytes) })
      ]));
    });

    return el('section', { class: 'card' }, [
      el('div', { class: 'card__head' }, [
        el('h2', { class: 'card__title', text: 'Хранилище' }),
        el('span', {
          class: 'badge ' + (report.persistent ? 'badge--kind' : 'badge--stop'),
          text: report.persistent ? 'localStorage' : 'только в памяти'
        })
      ]),
      report.persistent ? null : el('p', {
        class: 'card__note',
        text: 'Браузер запретил localStorage, поэтому данные живут только до перезагрузки страницы. ' +
              'Так бывает при открытии файла напрямую с диска или в приватном окне — откройте приложение по адресу сайта.'
      }),
      rows,
      el('div', { class: 'btn-row' }, [
        el('button', {
          class: 'btn btn--soft', type: 'button',
          onclick: function () {
            UI.confirm({
              title: 'Загрузить демо-данные?',
              text: 'Текущие меню, гости и лог будут полностью заменены демонстрационным набором.',
              confirmLabel: 'Загрузить демо'
            }).then(function (confirmed) {
              if (!confirmed) return;
              Store.resetToDemo().then(function (meta) {
                UI.setCurrency(meta.currency);
                document.dispatchEvent(new CustomEvent('meta:changed', { detail: meta }));
                UI.toast('Демо-данные загружены', 'ok');
                return refresh(container);
              });
            });
          }
        }, 'Загрузить демо-данные'),
        el('button', {
          class: 'btn btn--danger', type: 'button',
          onclick: function () {
            UI.confirm({
              title: 'Удалить все данные?',
              text: 'Меню, гости, бонусы и лог событий будут стёрты из localStorage без возможности восстановления. Сделайте экспорт, если данные нужны.',
              confirmLabel: 'Удалить всё'
            }).then(function (confirmed) {
              if (!confirmed) return;
              Store.clearAll()
                .then(function () { return Store.meta.get(); })
                .then(function (meta) {
                  UI.setCurrency(meta.currency);
                  document.dispatchEvent(new CustomEvent('meta:changed', { detail: meta }));
                  UI.toast('Все данные удалены', 'ok');
                  return refresh(container);
                });
            });
          }
        }, 'Удалить все данные')
      ])
    ]);
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 Б';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace('.', ',') + ' КБ';
    return (bytes / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';
  }

  /* ──────────────────────── регистрация модуля ──────────────────── */

  global.renderSettings = renderSettings;
  global.APP_MODULES = global.APP_MODULES || {};
  global.APP_MODULES.settings = {
    id: 'settings',
    title: 'Настройки',
    icon: ICONS.settings,
    render: renderSettings
  };
})(window);
