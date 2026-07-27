/**
 * loyalty.js — модуль «Программа лояльности».
 *
 * Список гостей (имя, телефон, баланс бонусов, история визитов),
 * поиск по телефону, ручное начисление и списание бонусов.
 *
 * Точка входа — renderLoyalty(container).
 */
(function (global) {
  'use strict';

  var el = UI.el;

  var state = {
    query: '',
    sort: 'bonus',      // 'bonus' | 'name' | 'recent'
    expandedId: null    // у какого гостя раскрыта история визитов
  };

  var ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    users: '<path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 20v-2a4 4 0 0 0-3-3.9"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    up: '<path d="m5 12 7-7 7 7"/><path d="M12 5v14"/>',
    down: '<path d="m19 12-7 7-7-7"/><path d="M12 19V5"/>'
  };

  var KIND_LABEL = {
    order: 'Заказ',
    accrual: 'Начисление',
    redeem: 'Списание'
  };

  /* ──────────────────────────── точка входа ─────────────────────── */

  function renderLoyalty(container) {
    return Promise.all([Store.customers.list(), Store.meta.get()]).then(function (result) {
      var customers = result[0];
      var meta = result[1];

      UI.clear(container);
      container.appendChild(buildHead(container, customers, meta));
      container.appendChild(buildToolbar(container));
      container.appendChild(buildList(container, filterAndSort(customers)));
    });
  }

  function refresh(container) { return renderLoyalty(container); }

  /* ────────────────────────────── шапка ─────────────────────────── */

  function buildHead(container, customers, meta) {
    var totalBonus = customers.reduce(function (sum, c) { return sum + (Number(c.bonus) || 0); }, 0);

    return UI.pageHead(
      'Программа лояльности',
      customers.length
        ? customers.length + ' ' + UI.plural(customers.length, 'гость', 'гостя', 'гостей') +
          ' · ' + UI.num(totalBonus) + ' бонусов на балансах · начисление ' + meta.bonusRate + '%'
        : 'Гостей пока нет',
      [
        el('button', {
          class: 'btn btn--primary', type: 'button',
          onclick: function () { openGuestForm(container, null); }
        }, [UI.icon(ICONS.plus, 16), 'Добавить гостя'])
      ]
    );
  }

  /* ───────────────────────────── тулбар ─────────────────────────── */

  function buildToolbar(container) {
    var search = el('input', {
      class: 'input search__input',
      type: 'search',
      inputmode: 'tel',
      placeholder: 'Поиск по телефону или имени',
      value: state.query,
      'aria-label': 'Поиск гостя',
      oninput: UI.debounce(function (event) {
        state.query = event.target.value;
        refresh(container).then(function () {
          var next = container.querySelector('.search__input');
          if (next) {
            next.focus();
            next.setSelectionRange(next.value.length, next.value.length);
          }
        });
      }, 220)
    });

    var sort = el('select', {
      class: 'input input--compact',
      'aria-label': 'Сортировка',
      onchange: function (event) {
        state.sort = event.target.value;
        refresh(container);
      }
    }, [
      el('option', { value: 'bonus', selected: state.sort === 'bonus' }, 'По балансу'),
      el('option', { value: 'name', selected: state.sort === 'name' }, 'По имени'),
      el('option', { value: 'recent', selected: state.sort === 'recent' }, 'По дате добавления')
    ]);

    return el('div', { class: 'toolbar' }, [
      el('div', { class: 'search' }, [UI.icon(ICONS.search, 16), search]),
      el('div', { class: 'toolbar__spacer' }),
      sort
    ]);
  }

  /* ─────────────────────── фильтрация и сортировка ──────────────── */

  function filterAndSort(customers) {
    var raw = state.query.trim();
    var digits = raw.replace(/\D+/g, '');
    var text = raw.toLowerCase();

    var filtered = customers.filter(function (customer) {
      if (!raw) return true;
      if (digits && String(customer.phone || '').indexOf(digits) !== -1) return true;
      return String(customer.name || '').toLowerCase().indexOf(text) !== -1;
    });

    return filtered.sort(function (a, b) {
      if (state.sort === 'name') return String(a.name).localeCompare(String(b.name), 'ru');
      if (state.sort === 'recent') return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      return (Number(b.bonus) || 0) - (Number(a.bonus) || 0);
    });
  }

  /* ──────────────────────── список гостей ───────────────────────── */

  function buildList(container, customers) {
    if (!customers.length) {
      return UI.empty({
        icon: ICONS.users,
        title: state.query ? 'Гость не найден' : 'В программе пока нет гостей',
        text: state.query
          ? 'Проверьте номер телефона или очистите поиск.'
          : 'Добавьте гостя — он сможет копить и тратить бонусы при заказе.',
        action: state.query ? null : el('button', {
          class: 'btn btn--primary', type: 'button',
          onclick: function () { openGuestForm(container, null); }
        }, 'Добавить гостя')
      });
    }

    var list = el('div', { class: 'guest-list' });
    customers.forEach(function (customer) { list.appendChild(guestCard(container, customer)); });
    return list;
  }

  function guestCard(container, customer) {
    var visits = Array.isArray(customer.visits) ? customer.visits : [];
    var expanded = state.expandedId === customer.id;
    var lastVisit = visits[0];

    var card = el('article', { class: 'guest' + (expanded ? ' is-expanded' : '') }, [
      el('div', { class: 'guest__main' }, [
        el('div', { class: 'guest__id' }, [
          el('div', { class: 'guest__name', text: customer.name }),
          el('div', { class: 'guest__phone', text: UI.phone(customer.phone) }),
          customer.note ? el('div', { class: 'guest__note', text: customer.note }) : null
        ]),
        el('div', { class: 'guest__balance' }, [
          el('div', { class: 'guest__balance-value', text: UI.num(customer.bonus) }),
          el('div', { class: 'guest__balance-label', text: 'бонусов' })
        ]),
        el('div', { class: 'guest__stats' }, [
          el('div', { text: visits.length + ' ' + UI.plural(visits.length, 'операция', 'операции', 'операций') }),
          el('div', { class: 'muted', text: lastVisit ? 'последняя ' + UI.dateTime(lastVisit.ts) : 'операций не было' })
        ]),
        el('div', { class: 'guest__actions' }, [
          el('button', {
            class: 'btn btn--sm btn--soft', type: 'button',
            onclick: function () { openBonusForm(container, customer, 'accrual'); }
          }, 'Начислить'),
          el('button', {
            class: 'btn btn--sm btn--ghost', type: 'button',
            disabled: (Number(customer.bonus) || 0) <= 0,
            onclick: function () { openBonusForm(container, customer, 'redeem'); }
          }, 'Списать'),
          el('button', {
            class: 'icon-btn', type: 'button', title: 'Редактировать', 'aria-label': 'Редактировать гостя',
            onclick: function () { openGuestForm(container, customer); }
          }, [UI.icon(ICONS.edit, 16)]),
          el('button', {
            class: 'icon-btn icon-btn--danger', type: 'button', title: 'Удалить', 'aria-label': 'Удалить гостя',
            onclick: function () { confirmDelete(container, customer); }
          }, [UI.icon(ICONS.trash, 16)])
        ])
      ]),
      el('button', {
        class: 'guest__toggle', type: 'button',
        'aria-expanded': expanded ? 'true' : 'false',
        onclick: function () {
          state.expandedId = expanded ? null : customer.id;
          refresh(container);
        }
      }, [
        el('span', { text: expanded ? 'Скрыть историю визитов' : 'История визитов' }),
        UI.icon(expanded ? ICONS.up : ICONS.down, 14)
      ])
    ]);

    if (expanded) card.appendChild(visitHistory(visits));
    return card;
  }

  function visitHistory(visits) {
    if (!visits.length) {
      return el('div', { class: 'history' }, [
        el('p', { class: 'muted', text: 'Пока ни одной операции. Проведите заказ в разделе «Меню» или начислите бонусы вручную.' })
      ]);
    }

    var table = el('table', { class: 'table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', {}, 'Дата'),
        el('th', {}, 'Тип'),
        el('th', { class: 'ta-right' }, 'Чек'),
        el('th', { class: 'ta-right' }, 'Бонусы'),
        el('th', { class: 'ta-right' }, 'Баланс'),
        el('th', {}, 'Комментарий')
      ]))
    ]);

    var body = el('tbody');
    visits.slice(0, 25).forEach(function (visit) {
      var delta = (Number(visit.earn) || 0) - (Number(visit.spend) || 0);
      body.appendChild(el('tr', {}, [
        el('td', { text: UI.dateTime(visit.ts) }),
        el('td', {}, [el('span', { class: 'badge badge--kind', text: KIND_LABEL[visit.kind] || visit.kind })]),
        el('td', { class: 'ta-right', text: visit.check ? UI.money(visit.check) : '—' }),
        el('td', {
          class: 'ta-right ' + (delta > 0 ? 'is-plus' : (delta < 0 ? 'is-minus' : '')),
          text: (delta > 0 ? '+' : '') + UI.num(delta)
        }),
        el('td', { class: 'ta-right', text: UI.num(visit.balanceAfter) }),
        el('td', { class: 'muted', text: visit.note || (visit.items && visit.items.length
          ? visit.items.map(function (i) { return i.name + '×' + i.qty; }).join(', ')
          : '—') })
      ]));
    });
    table.appendChild(body);

    var history = el('div', { class: 'history' }, [el('div', { class: 'table-scroll' }, table)]);
    if (visits.length > 25) {
      history.appendChild(el('p', { class: 'muted', text: 'Показаны последние 25 из ' + visits.length + ' операций.' }));
    }
    return history;
  }

  /* ────────────────────────── формы гостя ───────────────────────── */

  function openGuestForm(container, customer) {
    var nameField = UI.field({
      label: 'Имя', name: 'name', value: customer ? customer.name : '',
      placeholder: 'Анна Ковалёва', autofocus: true, required: true
    });
    var phoneField = UI.field({
      label: 'Телефон', name: 'phone', type: 'tel', inputmode: 'tel',
      value: customer ? UI.phone(customer.phone) : '',
      placeholder: '+7 (999) 123-45-67',
      hint: 'Телефон — идентификатор гостя, он должен быть уникальным'
    });
    var noteField = UI.field({
      label: 'Заметка', name: 'note', value: customer ? customer.note : '',
      placeholder: 'Предпочтения, аллергии, стол'
    });
    var bonusField = customer ? null : UI.field({
      label: 'Стартовый баланс', name: 'bonus', type: 'number', min: '0', step: '1',
      inputmode: 'numeric', value: '0'
    });

    var errorBox = el('div', { class: 'form-error', hidden: true });

    UI.modal({
      title: customer ? 'Редактирование гостя' : 'Новый гость',
      body: el('div', { class: 'form' }, [
        errorBox, nameField, phoneField, noteField, bonusField
      ]),
      actions: [
        { label: 'Отмена', kind: 'ghost' },
        {
          label: customer ? 'Сохранить' : 'Добавить',
          kind: 'primary',
          onClick: function (ctx) {
            var payload = {
              name: nameField.input.value,
              phone: phoneField.input.value,
              note: noteField.input.value
            };
            if (bonusField) payload.bonus = bonusField.input.value;

            var action = customer
              ? Store.customers.update(customer.id, payload)
              : Store.customers.create(payload);

            action.then(function (saved) {
              ctx.close();
              UI.toast(customer ? 'Данные гостя обновлены' : 'Гость «' + saved.name + '» добавлен', 'ok');
              return refresh(container);
            }).catch(function (err) {
              errorBox.textContent = err.message;
              errorBox.hidden = false;
            });
          }
        }
      ]
    });
  }

  function openBonusForm(container, customer, mode) {
    var isAccrual = mode === 'accrual';
    var balance = Number(customer.bonus) || 0;

    var pointsField = UI.field({
      label: isAccrual ? 'Сколько начислить' : 'Сколько списать',
      name: 'points', type: 'number', min: '1', step: '1', inputmode: 'numeric',
      value: '', autofocus: true, required: true,
      hint: isAccrual ? 'Текущий баланс: ' + UI.num(balance) : 'Доступно к списанию: ' + UI.num(balance)
    });
    if (!isAccrual) pointsField.input.max = String(balance);

    var noteField = UI.field({
      label: 'Комментарий', name: 'note',
      placeholder: isAccrual ? 'Компенсация, акция, день рождения' : 'Оплата бонусами'
    });

    var errorBox = el('div', { class: 'form-error', hidden: true });

    UI.modal({
      title: (isAccrual ? 'Начисление бонусов' : 'Списание бонусов') + ' · ' + customer.name,
      body: el('div', { class: 'form' }, [errorBox, pointsField, noteField]),
      actions: [
        { label: 'Отмена', kind: 'ghost' },
        {
          label: isAccrual ? 'Начислить' : 'Списать',
          kind: 'primary',
          onClick: function (ctx) {
            var points = Math.round(Number(pointsField.input.value));
            if (!isFinite(points) || points <= 0) {
              errorBox.textContent = 'Укажите положительное количество бонусов.';
              errorBox.hidden = false;
              return;
            }

            var action = isAccrual
              ? Store.customers.accrue(customer.id, points, noteField.input.value)
              : Store.customers.redeem(customer.id, points, noteField.input.value);

            action.then(function (updated) {
              ctx.close();
              UI.toast(
                (isAccrual ? 'Начислено ' : 'Списано ') + UI.num(points) +
                ' · баланс ' + UI.num(updated.bonus),
                'ok'
              );
              return refresh(container);
            }).catch(function (err) {
              errorBox.textContent = err.message;
              errorBox.hidden = false;
            });
          }
        }
      ]
    });
  }

  function confirmDelete(container, customer) {
    UI.confirm({
      title: 'Удалить гостя?',
      text: '«' + customer.name + '» и вся история визитов будут удалены. Отменить действие нельзя.',
      confirmLabel: 'Удалить'
    }).then(function (confirmed) {
      if (!confirmed) return;
      Store.customers.remove(customer.id)
        .then(function () {
          UI.toast('Гость удалён', 'ok');
          return refresh(container);
        })
        .catch(function (err) { UI.toast(err.message, 'error'); });
    });
  }

  /* ──────────────────────── регистрация модуля ──────────────────── */

  global.renderLoyalty = renderLoyalty;
  global.APP_MODULES = global.APP_MODULES || {};
  global.APP_MODULES.loyalty = {
    id: 'loyalty',
    title: 'Лояльность',
    icon: ICONS.users,
    render: renderLoyalty
  };
})(window);
