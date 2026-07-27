/**
 * menu.js — модуль «Меню».
 *
 * Две задачи в одном экране:
 *  1. Работа официанта: фильтр по категориям, поиск, набор заказа, проведение
 *     чека с привязкой к гостю (бонусы начисляются/списываются автоматически).
 *  2. Управление меню: добавление, редактирование, удаление, стоп-лист.
 *
 * Точка входа — renderMenu(container).
 */
(function (global) {
  'use strict';

  var el = UI.el;

  /* Состояние живёт на уровне модуля, чтобы фильтр и набранный заказ
     переживали перерисовку. Заказ намеренно НЕ пишется в localStorage —
     схема хранения ограничена четырьмя ключами из ТЗ. */
  var state = {
    category: 'all',
    query: '',
    showStopped: true,
    cart: [],          // [{ id, name, price, qty }]
    customerId: null,
    spend: 0,
    drawerOpen: false
  };

  var ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    dish: '<path d="M3 11h18"/><path d="M5 11a7 7 0 0 1 14 0"/><path d="M4 15h16"/>',
    cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.4 12h11.2L21 7H6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'
  };

  /* ────────────────────────── операции с заказом ─────────────────── */

  function cartTotal() {
    return state.cart.reduce(function (sum, line) {
      return sum + line.price * line.qty;
    }, 0);
  }

  function cartUnits() {
    return state.cart.reduce(function (sum, line) { return sum + line.qty; }, 0);
  }

  function addToCart(dish) {
    var line = state.cart.filter(function (l) { return l.id === dish.id; })[0];
    if (line) {
      line.qty += 1;
    } else {
      state.cart.push({ id: dish.id, name: dish.name, price: dish.price, qty: 1 });
    }
    clampSpend();
  }

  function changeQty(id, delta) {
    var line = state.cart.filter(function (l) { return l.id === id; })[0];
    if (!line) return;
    line.qty += delta;
    if (line.qty <= 0) {
      state.cart = state.cart.filter(function (l) { return l.id !== id; });
    }
    clampSpend();
  }

  function resetCart() {
    state.cart = [];
    state.customerId = null;
    state.spend = 0;
    state.drawerOpen = false;
  }

  /** Списать можно не больше баланса гостя и не больше суммы заказа. */
  function clampSpend(customer) {
    var limit = cartTotal();
    if (customer) limit = Math.min(limit, Number(customer.bonus) || 0);
    if (!state.customerId) limit = 0;
    state.spend = Math.max(0, Math.min(Math.round(state.spend), Math.floor(limit)));
  }

  /* ──────────────────────────── точка входа ─────────────────────── */

  function renderMenu(container) {
    return Promise.all([
      Store.menu.list(),
      Store.meta.get(),
      state.customerId ? Store.customers.get(state.customerId).catch(function () { return null; }) : null
    ]).then(function (result) {
      var dishes = result[0];
      var meta = result[1];
      var customer = result[2];

      if (customer === null) state.customerId = null;
      clampSpend(customer);

      UI.clear(container);
      container.appendChild(buildHead(container, dishes));
      container.appendChild(buildToolbar(container, dishes));

      var layout = el('div', { class: 'menu-layout' }, [
        buildGrid(container, dishes),
        buildOrderPanel(container, meta, customer)
      ]);
      container.appendChild(layout);

      if (state.cart.length) container.appendChild(buildCartPill(container));
    });
  }

  function refresh(container) { return renderMenu(container); }

  /* ────────────────────────────── шапка ─────────────────────────── */

  function buildHead(container, dishes) {
    var active = dishes.filter(function (d) { return d.status !== 'stop'; }).length;
    var stopped = dishes.length - active;

    return UI.pageHead(
      'Меню',
      dishes.length
        ? active + ' в продаже · ' + stopped + ' в стоп-листе'
        : 'Меню пустое — добавьте первое блюдо',
      [
        el('button', {
          class: 'btn btn--primary',
          type: 'button',
          onclick: function () { openDishForm(container, null); }
        }, [UI.icon(ICONS.plus, 16), 'Добавить блюдо'])
      ]
    );
  }

  /* ───────────────────────────── тулбар ─────────────────────────── */

  function buildToolbar(container, dishes) {
    var categories = {};
    dishes.forEach(function (d) { categories[d.category || 'Без категории'] = true; });
    var names = Object.keys(categories).sort(function (a, b) { return a.localeCompare(b, 'ru'); });

    var search = el('input', {
      class: 'input search__input',
      type: 'search',
      placeholder: 'Поиск по названию',
      value: state.query,
      'aria-label': 'Поиск блюда',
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

    var chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Категории' });
    chips.appendChild(chip('Все', 'all', container));
    names.forEach(function (name) { chips.appendChild(chip(name, name, container)); });

    return el('div', { class: 'toolbar' }, [
      el('div', { class: 'search' }, [UI.icon(ICONS.search, 16), search]),
      chips,
      el('label', { class: 'switch' }, [
        el('input', {
          type: 'checkbox',
          checked: state.showStopped,
          onchange: function (event) {
            state.showStopped = event.target.checked;
            refresh(container);
          }
        }),
        el('span', { text: 'Показывать стоп-лист' })
      ])
    ]);
  }

  function chip(label, value, container) {
    return el('button', {
      class: 'chip' + (state.category === value ? ' is-active' : ''),
      type: 'button',
      'aria-pressed': state.category === value ? 'true' : 'false',
      onclick: function () {
        state.category = value;
        refresh(container);
      }
    }, label);
  }

  /* ────────────────────────── сетка блюд ────────────────────────── */

  function visibleDishes(dishes) {
    var query = state.query.trim().toLowerCase();
    return dishes.filter(function (dish) {
      if (state.category !== 'all' && (dish.category || 'Без категории') !== state.category) return false;
      if (!state.showStopped && dish.status === 'stop') return false;
      if (query && dish.name.toLowerCase().indexOf(query) === -1) return false;
      return true;
    }).sort(function (a, b) {
      var byCategory = String(a.category || '').localeCompare(String(b.category || ''), 'ru');
      return byCategory !== 0 ? byCategory : a.name.localeCompare(b.name, 'ru');
    });
  }

  function buildGrid(container, dishes) {
    var list = visibleDishes(dishes);
    var wrap = el('div', { class: 'menu-grid-wrap' });

    if (!list.length) {
      wrap.appendChild(UI.empty({
        icon: ICONS.dish,
        title: dishes.length ? 'Ничего не найдено' : 'В меню пока нет блюд',
        text: dishes.length
          ? 'Измените фильтр или поисковый запрос.'
          : 'Добавьте блюда — они сразу станут доступны официанту.',
        action: dishes.length ? null : el('button', {
          class: 'btn btn--primary', type: 'button',
          onclick: function () { openDishForm(container, null); }
        }, 'Добавить блюдо')
      }));
      return wrap;
    }

    var grid = el('div', { class: 'menu-grid' });
    list.forEach(function (dish) { grid.appendChild(dishCard(container, dish)); });
    wrap.appendChild(grid);
    return wrap;
  }

  function dishCard(container, dish) {
    var stopped = dish.status === 'stop';
    var inCart = state.cart.filter(function (l) { return l.id === dish.id; })[0];

    var addButton = el('button', {
      class: 'dish__add',
      type: 'button',
      disabled: stopped,
      title: stopped ? 'Блюдо в стоп-листе' : 'Добавить в заказ',
      'aria-label': stopped
        ? dish.name + ' — в стоп-листе'
        : 'Добавить «' + dish.name + '» в заказ',
      onclick: function () {
        addToCart(dish);
        refresh(container);
      }
    }, [
      el('div', { class: 'dish__top' }, [
        el('span', { class: 'dish__category', text: dish.category || 'Без категории' }),
        stopped ? el('span', { class: 'badge badge--stop', text: 'стоп' }) : null,
        inCart ? el('span', { class: 'badge badge--count', text: '×' + inCart.qty }) : null
      ]),
      el('div', { class: 'dish__name', text: dish.name }),
      el('div', { class: 'dish__price', text: UI.money(dish.price) })
    ]);

    return el('div', { class: 'dish' + (stopped ? ' is-stopped' : '') }, [
      addButton,
      el('div', { class: 'dish__actions' }, [
        el('button', {
          class: 'icon-btn', type: 'button',
          title: stopped ? 'Вернуть в продажу' : 'Отправить в стоп-лист',
          'aria-label': stopped ? 'Вернуть в продажу' : 'Отправить в стоп-лист',
          onclick: function () {
            Store.menu.toggleStop(dish.id)
              .then(function (updated) {
                UI.toast(updated.status === 'stop'
                  ? '«' + updated.name + '» в стоп-листе'
                  : '«' + updated.name + '» снова в продаже', 'ok');
                return refresh(container);
              })
              .catch(function (err) { UI.toast(err.message, 'error'); });
          }
        }, [UI.icon(stopped
          ? '<path d="M5 12h14"/><path d="M12 5v14"/>'
          : '<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8"/>', 16)]),
        el('button', {
          class: 'icon-btn', type: 'button', title: 'Редактировать', 'aria-label': 'Редактировать блюдо',
          onclick: function () { openDishForm(container, dish); }
        }, [UI.icon(ICONS.edit, 16)]),
        el('button', {
          class: 'icon-btn icon-btn--danger', type: 'button', title: 'Удалить', 'aria-label': 'Удалить блюдо',
          onclick: function () { confirmDelete(container, dish); }
        }, [UI.icon(ICONS.trash, 16)])
      ])
    ]);
  }

  /* ───────────────────────── форма блюда ────────────────────────── */

  function openDishForm(container, dish) {
    Store.menu.suggestedCategories().then(function (categories) {
      var listId = 'dish-categories';
      var nameField = UI.field({
        label: 'Название', name: 'name', value: dish ? dish.name : '',
        placeholder: 'Например, Паста карбонара', autofocus: true, required: true
      });
      var priceField = UI.field({
        label: 'Цена', name: 'price', type: 'number', min: '0', step: '1',
        inputmode: 'decimal', value: dish ? dish.price : '', required: true
      });
      var categoryField = UI.field({
        label: 'Категория', name: 'category', value: dish ? dish.category : '',
        list: listId, placeholder: 'Горячее', hint: 'Можно выбрать из списка или ввести новую'
      });
      var statusField = UI.field({
        label: 'Статус', name: 'status', type: 'select',
        value: dish ? dish.status : 'active',
        options: [
          { value: 'active', label: 'Активно — в продаже' },
          { value: 'stop', label: 'Стоп-лист — недоступно' }
        ]
      });
      var descriptionField = UI.field({
        label: 'Описание', name: 'description', type: 'textarea',
        value: dish ? dish.description : '', placeholder: 'Состав, вес, особенности подачи'
      });

      var datalist = el('datalist', { id: listId });
      categories.forEach(function (name) { datalist.appendChild(el('option', { value: name })); });

      var errorBox = el('div', { class: 'form-error', hidden: true });

      var dialog = UI.modal({
        title: dish ? 'Редактирование блюда' : 'Новое блюдо',
        body: el('div', { class: 'form' }, [
          errorBox, datalist, nameField,
          el('div', { class: 'form-row' }, [priceField, categoryField]),
          statusField, descriptionField
        ]),
        actions: [
          { label: 'Отмена', kind: 'ghost' },
          {
            label: dish ? 'Сохранить' : 'Добавить',
            kind: 'primary',
            onClick: function (ctx) {
              var payload = {
                name: nameField.input.value,
                price: priceField.input.value,
                category: categoryField.input.value,
                status: statusField.input.value,
                description: descriptionField.input.value
              };
              var action = dish
                ? Store.menu.update(dish.id, payload)
                : Store.menu.create(payload);

              action.then(function (saved) {
                ctx.close();
                UI.toast(dish ? 'Блюдо обновлено' : 'Блюдо «' + saved.name + '» добавлено', 'ok');
                syncCartWithMenu();
                return refresh(container);
              }).catch(function (err) {
                errorBox.textContent = err.message;
                errorBox.hidden = false;
              });
            }
          }
        ]
      });
      return dialog;
    });
  }

  function confirmDelete(container, dish) {
    UI.confirm({
      title: 'Удалить блюдо?',
      text: '«' + dish.name + '» будет удалено из меню. Отменить действие нельзя.',
      confirmLabel: 'Удалить'
    }).then(function (confirmed) {
      if (!confirmed) return;
      Store.menu.remove(dish.id)
        .then(function () {
          state.cart = state.cart.filter(function (line) { return line.id !== dish.id; });
          clampSpend();
          UI.toast('Блюдо удалено', 'ok');
          return refresh(container);
        })
        .catch(function (err) { UI.toast(err.message, 'error'); });
    });
  }

  /** Цена в заказе не должна разъезжаться с ценой в меню после правки. */
  function syncCartWithMenu() {
    return Store.menu.list().then(function (dishes) {
      var byId = {};
      dishes.forEach(function (d) { byId[d.id] = d; });
      state.cart = state.cart
        .filter(function (line) { return byId[line.id]; })
        .map(function (line) {
          line.name = byId[line.id].name;
          line.price = byId[line.id].price;
          return line;
        });
      clampSpend();
    });
  }

  /* ──────────────────────── панель заказа ───────────────────────── */

  function buildOrderPanel(container, meta, customer) {
    var panel = el('aside', {
      class: 'order' + (state.drawerOpen ? ' is-open' : ''),
      'aria-label': 'Текущий заказ'
    });

    panel.appendChild(el('div', { class: 'order__head' }, [
      el('h2', { class: 'order__title' }, [UI.icon(ICONS.cart, 18), 'Заказ']),
      el('button', {
        class: 'icon-btn order__close', type: 'button', 'aria-label': 'Свернуть заказ',
        onclick: function () { state.drawerOpen = false; refresh(container); }
      }, [UI.icon('<path d="M18 6 6 18M6 6l12 12"/>', 18)])
    ]));

    if (!state.cart.length) {
      panel.appendChild(el('p', { class: 'order__empty', text: 'Нажмите на блюдо, чтобы добавить его в заказ.' }));
      return panel;
    }

    var lines = el('ul', { class: 'order__lines' });
    state.cart.forEach(function (line) {
      lines.appendChild(el('li', { class: 'order__line' }, [
        el('div', { class: 'order__line-main' }, [
          el('span', { class: 'order__line-name', text: line.name }),
          el('span', { class: 'order__line-price', text: UI.money(line.price * line.qty) })
        ]),
        el('div', { class: 'stepper' }, [
          el('button', {
            class: 'stepper__btn', type: 'button', 'aria-label': 'Убрать одну порцию',
            onclick: function () { changeQty(line.id, -1); refresh(container); }
          }, '−'),
          el('span', { class: 'stepper__value', text: String(line.qty) }),
          el('button', {
            class: 'stepper__btn', type: 'button', 'aria-label': 'Добавить порцию',
            onclick: function () { changeQty(line.id, 1); refresh(container); }
          }, '+')
        ])
      ]));
    });
    panel.appendChild(lines);

    panel.appendChild(buildGuestBlock(container, customer));

    var total = cartTotal();
    var payable = Math.max(0, total - state.spend);
    var earn = customer ? Math.floor(payable * (Number(meta.bonusRate) || 0) / 100) : 0;

    var totals = el('div', { class: 'order__totals' }, [
      totalRow('Позиций', String(state.cart.length) + ' · ' + cartUnits() + ' шт'),
      totalRow('Сумма', UI.money(total)),
      state.spend ? totalRow('Списание бонусов', '−' + UI.num(state.spend), 'is-minus') : null,
      totalRow('К оплате', UI.money(payable), 'is-total'),
      customer ? totalRow('Начислим бонусов', '+' + UI.num(earn) + ' (' + meta.bonusRate + '%)', 'is-plus') : null
    ]);
    panel.appendChild(totals);

    panel.appendChild(el('div', { class: 'order__actions' }, [
      el('button', {
        class: 'btn btn--ghost', type: 'button',
        onclick: function () { resetCart(); refresh(container); }
      }, 'Очистить'),
      el('button', {
        class: 'btn btn--primary', type: 'button',
        onclick: function (event) { submit(container, event.currentTarget); }
      }, 'Провести заказ')
    ]));

    return panel;
  }

  function totalRow(label, value, modifier) {
    return el('div', { class: 'order__total-row' + (modifier ? ' ' + modifier : '') }, [
      el('span', { text: label }),
      el('strong', { text: value })
    ]);
  }

  /* ───────────────────── привязка гостя к заказу ────────────────── */

  function buildGuestBlock(container, customer) {
    var block = el('div', { class: 'order__guest' });

    if (customer) {
      var balance = Number(customer.bonus) || 0;
      var maxSpend = Math.min(balance, Math.floor(cartTotal()));

      block.appendChild(el('div', { class: 'guest-chip' }, [
        el('div', {}, [
          el('div', { class: 'guest-chip__name', text: customer.name }),
          el('div', { class: 'guest-chip__meta', text: UI.phone(customer.phone) + ' · ' + UI.num(balance) + ' бонусов' })
        ]),
        el('button', {
          class: 'icon-btn', type: 'button', 'aria-label': 'Отвязать гостя',
          onclick: function () {
            state.customerId = null;
            state.spend = 0;
            refresh(container);
          }
        }, [UI.icon('<path d="M18 6 6 18M6 6l12 12"/>', 16)])
      ]));

      var spendInput = el('input', {
        class: 'input',
        type: 'number', min: '0', max: String(maxSpend), step: '1',
        inputmode: 'numeric',
        value: String(state.spend),
        'aria-label': 'Списать бонусов',
        disabled: maxSpend <= 0,
        onchange: function (event) {
          state.spend = Number(event.target.value) || 0;
          clampSpend(customer);
          refresh(container);
        }
      });

      block.appendChild(el('div', { class: 'spend-row' }, [
        el('span', { class: 'spend-row__label', text: 'Списать бонусов' }),
        spendInput,
        el('button', {
          class: 'btn btn--ghost btn--sm', type: 'button', disabled: maxSpend <= 0,
          onclick: function () {
            state.spend = maxSpend;
            refresh(container);
          }
        }, 'Максимум')
      ]));

      if (maxSpend <= 0) {
        block.appendChild(el('p', { class: 'order__hint', text: 'Бонусов для списания нет.' }));
      }
      return block;
    }

    var results = el('div', { class: 'guest-results' });
    var input = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Телефон гостя',
      inputmode: 'tel',
      'aria-label': 'Найти гостя по телефону',
      oninput: UI.debounce(function (event) {
        var value = event.target.value;
        UI.clear(results);
        if (String(value).replace(/\D+/g, '').length < 3) return;

        Store.customers.findByPhone(value).then(function (found) {
          if (!found.length) {
            results.appendChild(el('p', { class: 'order__hint', text: 'Гость не найден. Заведите его в разделе «Лояльность».' }));
            return;
          }
          found.slice(0, 5).forEach(function (guest) {
            results.appendChild(el('button', {
              class: 'guest-result', type: 'button',
              onclick: function () {
                state.customerId = guest.id;
                state.spend = 0;
                refresh(container);
              }
            }, [
              el('span', { class: 'guest-result__name', text: guest.name }),
              el('span', { class: 'guest-result__meta', text: UI.phone(guest.phone) + ' · ' + UI.num(guest.bonus) + ' б.' })
            ]));
          });
        });
      }, 250)
    });

    block.appendChild(el('div', { class: 'field' }, [
      el('span', { class: 'field__label', text: 'Гость (необязательно)' }),
      input
    ]));
    block.appendChild(results);
    return block;
  }

  /* ─────────────────────── проведение заказа ────────────────────── */

  function submit(container, button) {
    if (!state.cart.length) return;
    button.disabled = true;

    Store.submitOrder({
      items: state.cart,
      customerId: state.customerId,
      spend: state.spend
    })
      .then(function (receipt) {
        var message = 'Заказ проведён на ' + UI.money(receipt.payable);
        if (receipt.customer) {
          message += ' · ' + receipt.customer.name + ': +' + UI.num(receipt.earn) + ' бонусов';
        }
        resetCart();
        UI.toast(message, 'ok');
        return refresh(container);
      })
      .catch(function (err) {
        button.disabled = false;
        UI.toast(err.message, 'error');
      });
  }

  /* ─────────────── плавающая кнопка заказа (мобильные) ───────────── */

  function buildCartPill(container) {
    return el('button', {
      class: 'cart-pill' + (state.drawerOpen ? ' is-hidden' : ''),
      type: 'button',
      onclick: function () { state.drawerOpen = true; refresh(container); }
    }, [
      UI.icon(ICONS.cart, 18),
      el('span', { text: cartUnits() + ' ' + UI.plural(cartUnits(), 'позиция', 'позиции', 'позиций') }),
      el('strong', { text: UI.money(cartTotal()) })
    ]);
  }

  /* ──────────────────────── регистрация модуля ──────────────────── */

  global.renderMenu = renderMenu;
  global.APP_MODULES = global.APP_MODULES || {};
  global.APP_MODULES.menu = {
    id: 'menu',
    title: 'Меню',
    icon: ICONS.dish,
    render: renderMenu
  };
})(window);
