/**
 * analytics.js — модуль «Аналитика».
 *
 * Считает всё из localStorage: счётчики по гостям и меню, график активности
 * за последние 7 дней (по analytics_events) и топ-3 блюда.
 *
 * ПРОТОТИП: если событий ещё нет, график показывает демо-данные, а топ-3
 * блюд захардкожен — оба места помечены в интерфейсе и собраны здесь,
 * чтобы их было легко заменить на реальный запрос к API.
 *
 * Точка входа — renderAnalytics(container).
 */
(function (global) {
  'use strict';

  var el = UI.el;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var ICONS = {
    chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 9v9M17 12v6"/>',
    star: '<path d="m12 3 2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8z"/>'
  };

  /* ── ЗАГЛУШКА №1: топ-3 популярных блюда (по ТЗ — захардкожено) ── */
  var TOP_DISHES = [
    { name: 'Паста карбонара', orders: 128, share: 100 },
    { name: 'Стейк рибай', orders: 96, share: 75 },
    { name: 'Цезарь с цыплёнком', orders: 74, share: 58 }
  ];

  /* ── ЗАГЛУШКА №2: демо-ряд для графика, если событий ещё нет ───── */
  var demoSeriesCache = null;

  function demoSeries(days) {
    if (demoSeriesCache) return demoSeriesCache;
    // Детерминированный ГПСЧ: ряд не «прыгает» при каждой перерисовке.
    var seed = 20260727;
    function random() {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    }
    demoSeriesCache = days.map(function () { return 6 + Math.round(random() * 22); });
    return demoSeriesCache;
  }

  /* ─────────── ширина графика зависит от размера экрана ─────────── */

  var lastChartMode = null;

  function chartMode() {
    return (global.innerWidth || 1024) < 700 ? 'narrow' : 'wide';
  }

  // Поворот телефона меняет режим — перерисуем, но только если открыт
  // именно этот раздел.
  global.addEventListener('resize', UI.debounce(function () {
    if (chartMode() === lastChartMode) return;
    if (!global.App || global.App.route !== 'analytics') return;
    var view = document.getElementById('view');
    if (view) renderAnalytics(view);
  }, 250));

  /* ──────────────────────────── точка входа ─────────────────────── */

  function renderAnalytics(container) {
    lastChartMode = chartMode();
    return Promise.all([
      Store.customers.list(),
      Store.menu.list(),
      Store.events.list()
    ]).then(function (result) {
      var customers = result[0];
      var dishes = result[1];
      var events = result[2];

      var week = buildWeek(events);
      var stats = buildStats(customers, dishes, events);

      UI.clear(container);
      container.appendChild(UI.pageHead(
        'Аналитика',
        'Считается по данным из localStorage: ' + events.length +
        ' ' + UI.plural(events.length, 'событие', 'события', 'событий') + ' в логе'
      ));

      container.appendChild(buildTiles(stats));

      container.appendChild(el('div', { class: 'analytics-grid' }, [
        buildChartCard(week),
        buildTopDishesCard()
      ]));

      container.appendChild(buildEventsCard(container, events));
    });
  }

  /* ─────────────────────────── подсчёты ─────────────────────────── */

  function startOfDay(date) {
    var copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy;
  }

  /** Последние 7 дней, включая сегодня: [{ date, label, count, orders, revenue }] */
  function buildWeek(events) {
    var today = startOfDay(new Date());
    var days = [];

    for (var offset = 6; offset >= 0; offset--) {
      var date = new Date(today);
      date.setDate(today.getDate() - offset);
      days.push({ date: date, label: UI.dateShort(date), count: 0, orders: 0, revenue: 0 });
    }

    var firstMs = days[0].date.getTime();
    events.forEach(function (event) {
      var ts = new Date(event.ts).getTime();
      if (isNaN(ts) || ts < firstMs) return;
      var index = Math.floor((startOfDay(new Date(ts)).getTime() - firstMs) / 86400000);
      if (index < 0 || index >= days.length) return;

      days[index].count += 1;
      if (event.type === 'order.create') {
        days[index].orders += 1;
        days[index].revenue += Number(event.payload && event.payload.payable) || 0;
      }
    });

    var real = days.some(function (day) { return day.count > 0; });
    if (!real) {
      var demo = demoSeries(days);
      days.forEach(function (day, index) { day.count = demo[index]; });
    }

    return { days: days, isDemo: !real };
  }

  function buildStats(customers, dishes, events) {
    var weekAgo = Date.now() - 7 * 86400000;
    var orders = events.filter(function (event) {
      return event.type === 'order.create' && new Date(event.ts).getTime() >= weekAgo;
    });

    var revenue = orders.reduce(function (sum, event) {
      return sum + (Number(event.payload && event.payload.payable) || 0);
    }, 0);

    return {
      customers: customers.length,
      bonuses: customers.reduce(function (sum, c) { return sum + (Number(c.bonus) || 0); }, 0),
      dishes: dishes.length,
      active: dishes.filter(function (d) { return d.status !== 'stop'; }).length,
      stopped: dishes.filter(function (d) { return d.status === 'stop'; }).length,
      orders: orders.length,
      revenue: revenue,
      average: orders.length ? revenue / orders.length : 0
    };
  }

  /* ────────────────────────── плитки-счётчики ───────────────────── */

  function buildTiles(stats) {
    var grid = el('div', { class: 'tiles' });

    [
      { label: 'Гостей в системе', value: UI.num(stats.customers), hint: UI.num(stats.bonuses) + ' бонусов на балансах' },
      { label: 'Блюд в меню', value: UI.num(stats.dishes), hint: stats.active + ' в продаже · ' + stats.stopped + ' в стопе' },
      { label: 'Заказов за 7 дней', value: UI.num(stats.orders), hint: 'Проведено через раздел «Меню»' },
      { label: 'Выручка за 7 дней', value: UI.money(stats.revenue), hint: 'Средний чек ' + UI.money(stats.average) }
    ].forEach(function (tile) {
      grid.appendChild(el('div', { class: 'tile' }, [
        el('div', { class: 'tile__label', text: tile.label }),
        el('div', { class: 'tile__value', text: tile.value }),
        el('div', { class: 'tile__hint', text: tile.hint })
      ]));
    });

    return grid;
  }

  /* ─────────────────────── график активности ────────────────────── */

  function svg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (attrs[key] !== null && attrs[key] !== undefined) node.setAttribute(key, attrs[key]);
    });
    return node;
  }

  /** Столбик со скруглённой верхушкой, посаженный на базовую линию. */
  function barPath(x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height);
    return 'M' + x + ' ' + (y + height) +
      'V' + (y + r) +
      'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + (-r) +
      'h' + (width - 2 * r) +
      'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r +
      'V' + (y + height) + 'Z';
  }

  function buildChartCard(week) {
    var days = week.days;
    var values = days.map(function (day) { return day.count; });
    var peak = Math.max.apply(null, values.concat([1]));
    var scaleMax = Math.max(1, Math.ceil(peak * 1.15));

    // На узком экране viewBox тоже сужаем: иначе картинка ужимается втрое
    // и подписи внутри неё становятся нечитаемыми.
    var narrow = chartMode() === 'narrow';
    var W = narrow ? 400 : 720;
    var H = narrow ? 240 : 260;
    var PAD = narrow ? { t: 26, r: 6, b: 32, l: 6 } : { t: 30, r: 12, b: 36, l: 12 };
    var plotW = W - PAD.l - PAD.r;
    var plotH = H - PAD.t - PAD.b;
    var band = plotW / days.length;
    var barW = Math.min(narrow ? 34 : 64, band - (narrow ? 10 : 18));  // ≥ 2px зазора между столбиками
    var baseline = PAD.t + plotH;

    var chart = svg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart',
      role: 'img',
      'aria-label': 'Активность за последние 7 дней: ' + days.map(function (day) {
        return day.label + ' — ' + day.count;
      }).join(', ')
    });

    // Рецессивная сетка
    [0, 0.5, 1].forEach(function (ratio) {
      var y = baseline - plotH * ratio;
      chart.appendChild(svg('line', {
        x1: PAD.l, x2: W - PAD.r, y1: y, y2: y,
        class: ratio === 0 ? 'chart__axis' : 'chart__grid'
      }));
    });

    var tooltip = el('div', { class: 'chart-tip', hidden: true });

    days.forEach(function (day, index) {
      var x = PAD.l + band * index + (band - barW) / 2;
      var height = Math.round(plotH * (day.count / scaleMax));
      var y = baseline - height;

      if (height > 0) {
        chart.appendChild(svg('path', { d: barPath(x, y, barW, height, 4), class: 'chart__bar' }));
      }

      var label = svg('text', {
        x: x + barW / 2, y: y - 9, class: 'chart__value', 'text-anchor': 'middle'
      });
      label.textContent = String(day.count);
      chart.appendChild(label);

      var axisLabel = svg('text', {
        x: x + barW / 2, y: baseline + 22, class: 'chart__label', 'text-anchor': 'middle'
      });
      axisLabel.textContent = day.label;
      chart.appendChild(axisLabel);

      // Прозрачная зона наведения шире самого столбика
      var hit = svg('rect', {
        x: PAD.l + band * index, y: PAD.t, width: band, height: plotH,
        fill: 'transparent', class: 'chart__hit'
      });
      hit.addEventListener('mouseenter', function () {
        UI.clear(tooltip);
        UI.append(tooltip, [
          el('strong', { text: day.label }),
          el('span', { text: day.count + ' ' + UI.plural(day.count, 'событие', 'события', 'событий') }),
          week.isDemo ? null : el('span', {
            class: 'muted',
            text: day.orders + ' ' + UI.plural(day.orders, 'заказ', 'заказа', 'заказов') +
              (day.revenue ? ' · ' + UI.money(day.revenue) : '')
          })
        ]);
        tooltip.hidden = false;
        tooltip.style.left = ((PAD.l + band * index + band / 2) / W * 100) + '%';
      });
      hit.addEventListener('mouseleave', function () { tooltip.hidden = true; });
      chart.appendChild(hit);
    });

    var card = el('section', { class: 'card' }, [
      el('div', { class: 'card__head' }, [
        el('h2', { class: 'card__title' }, [UI.icon(ICONS.chart, 18), 'Активность за 7 дней']),
        week.isDemo
          ? el('span', { class: 'badge badge--demo', text: 'демо-данные' })
          : el('span', { class: 'card__hint', text: 'событий в системе' })
      ]),
      el('div', { class: 'chart-wrap' }, [chart, tooltip]),
      buildChartTable(days)
    ]);

    if (week.isDemo) {
      card.appendChild(el('p', {
        class: 'card__note',
        text: 'Реальных событий за период нет — показан случайный ряд-заглушка. Проведите заказ в разделе «Меню», и график начнёт считать по факту.'
      }));
    }

    return card;
  }

  /** Табличное представление того же ряда — доступность и печать. */
  function buildChartTable(days) {
    var table = el('table', { class: 'table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', {}, 'День'),
        el('th', { class: 'ta-right' }, 'Событий'),
        el('th', { class: 'ta-right' }, 'Заказов'),
        el('th', { class: 'ta-right' }, 'Выручка')
      ]))
    ]);

    var body = el('tbody');
    days.forEach(function (day) {
      body.appendChild(el('tr', {}, [
        el('td', { text: day.label }),
        el('td', { class: 'ta-right', text: UI.num(day.count) }),
        el('td', { class: 'ta-right', text: UI.num(day.orders) }),
        el('td', { class: 'ta-right', text: day.revenue ? UI.money(day.revenue) : '—' })
      ]));
    });
    table.appendChild(body);

    return el('details', { class: 'details' }, [
      el('summary', {}, 'Показать таблицей'),
      el('div', { class: 'table-scroll' }, table)
    ]);
  }

  /* ────────────────────────── топ-3 блюда ───────────────────────── */

  function buildTopDishesCard() {
    var list = el('ol', { class: 'top-list' });

    TOP_DISHES.forEach(function (dish, index) {
      list.appendChild(el('li', { class: 'top-item' }, [
        el('span', { class: 'top-item__rank', text: String(index + 1) }),
        el('div', { class: 'top-item__body' }, [
          el('div', { class: 'top-item__row' }, [
            el('span', { class: 'top-item__name', text: dish.name }),
            el('span', { class: 'top-item__value', text: dish.orders + ' зак.' })
          ]),
          el('div', { class: 'meter' }, [
            el('div', { class: 'meter__fill', style: { width: dish.share + '%' } })
          ])
        ])
      ]));
    });

    return el('section', { class: 'card' }, [
      el('div', { class: 'card__head' }, [
        el('h2', { class: 'card__title' }, [UI.icon(ICONS.star, 18), 'Топ-3 блюда']),
        el('span', { class: 'badge badge--demo', text: 'демо-данные' })
      ]),
      list,
      el('p', {
        class: 'card__note',
        text: 'Для прототипа список зафиксирован в коде (analytics.js → TOP_DISHES). На бэкенде заменяется агрегатом по позициям заказов.'
      })
    ]);
  }

  /* ───────────────────────── лента событий ──────────────────────── */

  var EVENT_LABEL = {
    'order.create': 'Проведён заказ',
    'menu.create': 'Добавлено блюдо',
    'menu.update': 'Изменено блюдо',
    'menu.delete': 'Удалено блюдо',
    'loyalty.create': 'Добавлен гость',
    'loyalty.update': 'Изменён гость',
    'loyalty.delete': 'Удалён гость',
    'loyalty.accrual': 'Начислены бонусы',
    'loyalty.redeem': 'Списаны бонусы',
    'loyalty.order': 'Бонусы по заказу',
    'settings.update': 'Изменены настройки',
    'settings.import': 'Импорт данных',
    'system.seed': 'Загружены демо-данные'
  };

  function describe(event) {
    var payload = event.payload || {};
    if (event.type === 'order.create') {
      return UI.money(payload.payable) + ' · ' + payload.positions + ' поз.' +
        (payload.earn ? ' · +' + payload.earn + ' бон.' : '');
    }
    if (payload.name) return String(payload.name);
    if (payload.keys) return payload.keys.join(', ');
    return '';
  }

  function buildEventsCard(container, events) {
    var card = el('section', { class: 'card' }, [
      el('div', { class: 'card__head' }, [
        el('h2', { class: 'card__title', text: 'Последние события' }),
        el('button', {
          class: 'btn btn--ghost btn--sm', type: 'button',
          disabled: !events.length,
          onclick: function () {
            UI.confirm({
              title: 'Очистить лог событий?',
              text: 'Записи из analytics_events будут удалены. Меню и гости не пострадают.',
              confirmLabel: 'Очистить'
            }).then(function (confirmed) {
              if (!confirmed) return;
              Store.events.clear().then(function () {
                demoSeriesCache = null;
                UI.toast('Лог очищен', 'ok');
                return renderAnalytics(container);
              });
            });
          }
        }, 'Очистить лог')
      ])
    ]);

    if (!events.length) {
      card.appendChild(el('p', { class: 'muted', text: 'Событий пока нет.' }));
      return card;
    }

    var list = el('ul', { class: 'feed' });
    events.slice(0, 12).forEach(function (event) {
      list.appendChild(el('li', { class: 'feed__item' }, [
        el('span', { class: 'feed__time', text: UI.dateTime(event.ts) }),
        el('span', { class: 'feed__type', text: EVENT_LABEL[event.type] || event.type }),
        el('span', { class: 'feed__detail muted', text: describe(event) })
      ]));
    });
    card.appendChild(list);

    return card;
  }

  /* ──────────────────────── регистрация модуля ──────────────────── */

  global.renderAnalytics = renderAnalytics;
  global.APP_MODULES = global.APP_MODULES || {};
  global.APP_MODULES.analytics = {
    id: 'analytics',
    title: 'Аналитика',
    icon: ICONS.chart,
    render: renderAnalytics
  };
})(window);
