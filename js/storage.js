/**
 * storage.js — слой доступа к данным.
 *
 * Это ЕДИНСТВЕННОЕ место в приложении, которое знает про localStorage.
 * Модули (menu.js, loyalty.js, ...) работают только через Store.*, никогда
 * не трогают localStorage напрямую.
 *
 * ВСЕ методы асинхронные (возвращают Promise) — специально, чтобы перенос
 * на бэкенд был заменой тел функций, а не переписыванием вызывающего кода:
 *
 *   driverRead(KEYS.MENU, [])            ->  fetch(API + '/menu').then(r => r.json())
 *   driverWrite(KEYS.MENU, items)        ->  fetch(API + '/menu', { method:'PUT', ... })
 *
 * Формат хранения — JSON под фиксированными ключами:
 *   restaurant_meta    — { id, chainId, name, currency, bonusRate, ... }
 *   menu_items         — [ { id, name, price, category, status, ... } ]
 *   loyalty_customers  — [ { id, name, phone, bonus, visits: [...] } ]
 *   analytics_events   — [ { id, type, payload, ts } ]
 */
(function (global) {
  'use strict';

  var KEYS = {
    META: 'restaurant_meta',
    MENU: 'menu_items',
    CUSTOMERS: 'loyalty_customers',
    EVENTS: 'analytics_events'
  };

  var SCHEMA_VERSION = 1;
  var EVENTS_LIMIT = 500;   // лог не растёт бесконечно — держим последние N событий
  var LATENCY_MS = 0;       // поставь 300, чтобы проверить UI на «медленной сети»

  /* ─────────────────────────── утилиты ─────────────────────────── */

  function uid(prefix) {
    return (prefix || 'id') + '_' +
      Date.now().toString(36) + '_' +
      Math.random().toString(36).slice(2, 7);
  }

  function nowIso() { return new Date().toISOString(); }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function ok(value) {
    var payload = clone(value);
    if (!LATENCY_MS) return Promise.resolve(payload);
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(payload); }, LATENCY_MS);
    });
  }

  function fail(message) {
    return Promise.reject(new Error(message));
  }

  /** Телефон хранится как «только цифры», 8XXX приводится к 7XXX. */
  function normalizePhone(input) {
    var digits = String(input == null ? '' : input).replace(/\D+/g, '');
    if (digits.length === 11 && digits.charAt(0) === '8') digits = '7' + digits.slice(1);
    if (digits.length === 10) digits = '7' + digits;
    return digits;
  }

  /* ──────────────────────── драйвер хранилища ───────────────────── */
  /* Заменить эти две функции на fetch() — и приложение уедет на бэкенд. */

  /* Запасное хранилище в памяти. Нужно там, где localStorage запрещён:
     файл, открытый по file:// на Android, приватное окно, встроенный
     просмотрщик в мессенджере. Приложение остаётся рабочим, но данные
     живут до перезагрузки страницы — интерфейс об этом предупреждает. */
  var memory = {};
  var persistent = probeStorage();

  function probeStorage() {
    try {
      var probe = '__probe__';
      global.localStorage.setItem(probe, '1');
      global.localStorage.removeItem(probe);
      return true;
    } catch (err) {
      console.warn('[storage] localStorage недоступен — работаем в памяти:', err && err.name);
      return false;
    }
  }

  function isQuotaError(err) {
    if (!err) return false;
    return err.name === 'QuotaExceededError' ||
           err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
           err.code === 22 || err.code === 1014;
  }

  function driverRead(key, fallback) {
    if (!persistent) {
      return memory[key] === undefined ? clone(fallback) : clone(memory[key]);
    }
    try {
      var raw = global.localStorage.getItem(key);
      if (raw === null || raw === '') return clone(fallback);
      return JSON.parse(raw);
    } catch (err) {
      console.warn('[storage] не удалось прочитать "' + key + '":', err);
      return clone(fallback);
    }
  }

  function driverWrite(key, value) {
    if (persistent) {
      try {
        global.localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch (err) {
        // Переполнение — это про данные, о нём нужно сказать вслух.
        // Запрет доступа — про окружение, его переживаем в памяти.
        if (isQuotaError(err)) {
          console.error('[storage] хранилище переполнено:', err);
          throw new Error('Хранилище переполнено. Выгрузите данные в JSON и очистите лог событий.');
        }
        console.warn('[storage] запись запрещена, переходим в память:', err && err.name);
        persistent = false;
      }
    }
    memory[key] = clone(value);
    return true;
  }

  /** false — данные не переживут перезагрузку страницы. */
  function isPersistent() { return persistent; }

  /* ──────────────────────────── дефолты ─────────────────────────── */

  var DEFAULT_META = {
    id: 'venue_1',        // id заведения
    chainId: null,        // зарезервировано под сеть: одна учётка — много заведений
    name: 'Мой ресторан',
    currency: '₽',
    bonusRate: 5,         // % от чека, начисляемый гостю бонусами
    schemaVersion: SCHEMA_VERSION,
    createdAt: null,
    seeded: false
  };

  var CATEGORIES = ['Закуски', 'Салаты', 'Супы', 'Горячее', 'Гарниры', 'Десерты', 'Напитки', 'Бар'];

  /* ──────────────────────────── meta ────────────────────────────── */

  function readMeta() {
    var stored = driverRead(KEYS.META, null);
    var meta = {};
    Object.keys(DEFAULT_META).forEach(function (k) { meta[k] = DEFAULT_META[k]; });
    if (stored && typeof stored === 'object') {
      Object.keys(stored).forEach(function (k) { meta[k] = stored[k]; });
    }
    if (!meta.createdAt) meta.createdAt = nowIso();
    return meta;
  }

  var meta = {
    get: function () {
      return ok(readMeta());
    },
    update: function (patch) {
      var next = readMeta();
      if (patch && typeof patch === 'object') {
        Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
      }
      if (typeof next.name === 'string') next.name = next.name.trim();
      if (!next.name) return fail('Название ресторана не может быть пустым.');

      var rate = Number(next.bonusRate);
      if (!isFinite(rate) || rate < 0 || rate > 100) return fail('Процент начисления должен быть числом от 0 до 100.');
      next.bonusRate = Math.round(rate * 10) / 10;

      next.schemaVersion = SCHEMA_VERSION;
      driverWrite(KEYS.META, next);
      return ok(next);
    }
  };

  /* ──────────────────────────── меню ────────────────────────────── */

  function readMenu() {
    var list = driverRead(KEYS.MENU, []);
    return Array.isArray(list) ? list : [];
  }

  function validateDish(data) {
    var name = String(data && data.name != null ? data.name : '').trim();
    if (!name) return { error: 'Укажите название блюда.' };

    var price = Number(String(data && data.price != null ? data.price : '').replace(',', '.'));
    if (!isFinite(price) || price < 0) return { error: 'Цена должна быть неотрицательным числом.' };

    var category = String(data && data.category != null ? data.category : '').trim() || 'Без категории';
    var status = data && data.status === 'stop' ? 'stop' : 'active';

    return {
      value: {
        name: name,
        price: Math.round(price * 100) / 100,
        category: category,
        status: status,
        description: String(data && data.description != null ? data.description : '').trim()
      }
    };
  }

  var menu = {
    list: function () {
      return ok(readMenu());
    },

    get: function (id) {
      var found = readMenu().filter(function (d) { return d.id === id; })[0];
      return found ? ok(found) : fail('Блюдо не найдено.');
    },

    categories: function () {
      var seen = {};
      readMenu().forEach(function (d) { if (d.category) seen[d.category] = true; });
      return ok(Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, 'ru'); }));
    },

    /** Справочник категорий для выпадающих списков (дефолтные + уже использованные). */
    suggestedCategories: function () {
      var seen = {};
      CATEGORIES.forEach(function (c) { seen[c] = true; });
      readMenu().forEach(function (d) { if (d.category) seen[d.category] = true; });
      return ok(Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, 'ru'); }));
    },

    create: function (data) {
      var checked = validateDish(data);
      if (checked.error) return fail(checked.error);

      var list = readMenu();
      var dish = checked.value;
      dish.id = uid('dish');
      dish.createdAt = nowIso();
      dish.updatedAt = dish.createdAt;

      list.push(dish);
      driverWrite(KEYS.MENU, list);
      events.log('menu.create', { dishId: dish.id, name: dish.name, price: dish.price });
      return ok(dish);
    },

    update: function (id, patch) {
      var list = readMenu();
      var index = -1;
      list.forEach(function (d, i) { if (d.id === id) index = i; });
      if (index < 0) return fail('Блюдо не найдено.');

      var merged = {};
      Object.keys(list[index]).forEach(function (k) { merged[k] = list[index][k]; });
      Object.keys(patch || {}).forEach(function (k) { merged[k] = patch[k]; });

      var checked = validateDish(merged);
      if (checked.error) return fail(checked.error);

      var dish = checked.value;
      dish.id = list[index].id;
      dish.createdAt = list[index].createdAt || nowIso();
      dish.updatedAt = nowIso();

      list[index] = dish;
      driverWrite(KEYS.MENU, list);
      events.log('menu.update', { dishId: dish.id, name: dish.name, status: dish.status });
      return ok(dish);
    },

    remove: function (id) {
      var list = readMenu();
      var removed = list.filter(function (d) { return d.id === id; })[0];
      if (!removed) return fail('Блюдо не найдено.');

      driverWrite(KEYS.MENU, list.filter(function (d) { return d.id !== id; }));
      events.log('menu.delete', { dishId: id, name: removed.name });
      return ok(removed);
    },

    toggleStop: function (id) {
      var dish = readMenu().filter(function (d) { return d.id === id; })[0];
      if (!dish) return fail('Блюдо не найдено.');
      return menu.update(id, { status: dish.status === 'stop' ? 'active' : 'stop' });
    }
  };

  /* ─────────────────────────── лояльность ───────────────────────── */

  function readCustomers() {
    var list = driverRead(KEYS.CUSTOMERS, []);
    return Array.isArray(list) ? list : [];
  }

  var customers = {
    list: function () {
      return ok(readCustomers());
    },

    get: function (id) {
      var found = readCustomers().filter(function (c) { return c.id === id; })[0];
      return found ? ok(found) : fail('Гость не найден.');
    },

    /** Поиск по телефону: совпадение по подстроке из цифр. */
    findByPhone: function (query) {
      var digits = String(query == null ? '' : query).replace(/\D+/g, '');
      if (!digits) return ok([]);
      return ok(readCustomers().filter(function (c) {
        return String(c.phone || '').indexOf(digits) !== -1;
      }));
    },

    create: function (data) {
      var name = String(data && data.name != null ? data.name : '').trim();
      if (!name) return fail('Укажите имя гостя.');

      var phone = normalizePhone(data && data.phone);
      if (phone.length < 10) return fail('Укажите телефон полностью (не менее 10 цифр).');

      var list = readCustomers();
      var duplicate = list.filter(function (c) { return c.phone === phone; })[0];
      if (duplicate) return fail('Гость с таким телефоном уже есть: ' + duplicate.name + '.');

      var bonus = Number(data && data.bonus) || 0;
      if (bonus < 0) return fail('Стартовый баланс не может быть отрицательным.');

      var customer = {
        id: uid('guest'),
        name: name,
        phone: phone,
        bonus: Math.round(bonus),
        note: String(data && data.note != null ? data.note : '').trim(),
        createdAt: nowIso(),
        visits: []
      };

      list.push(customer);
      driverWrite(KEYS.CUSTOMERS, list);
      events.log('loyalty.create', { customerId: customer.id, name: customer.name });
      return ok(customer);
    },

    update: function (id, patch) {
      var list = readCustomers();
      var index = -1;
      list.forEach(function (c, i) { if (c.id === id) index = i; });
      if (index < 0) return fail('Гость не найден.');

      var customer = list[index];
      if (patch && patch.name !== undefined) {
        var name = String(patch.name).trim();
        if (!name) return fail('Укажите имя гостя.');
        customer.name = name;
      }
      if (patch && patch.phone !== undefined) {
        var phone = normalizePhone(patch.phone);
        if (phone.length < 10) return fail('Укажите телефон полностью (не менее 10 цифр).');
        var clash = list.filter(function (c) { return c.phone === phone && c.id !== id; })[0];
        if (clash) return fail('Телефон уже занят гостем «' + clash.name + '».');
        customer.phone = phone;
      }
      if (patch && patch.note !== undefined) customer.note = String(patch.note).trim();

      driverWrite(KEYS.CUSTOMERS, list);
      events.log('loyalty.update', { customerId: id, name: customer.name });
      return ok(customer);
    },

    remove: function (id) {
      var list = readCustomers();
      var removed = list.filter(function (c) { return c.id === id; })[0];
      if (!removed) return fail('Гость не найден.');

      driverWrite(KEYS.CUSTOMERS, list.filter(function (c) { return c.id !== id; }));
      events.log('loyalty.delete', { customerId: id, name: removed.name });
      return ok(removed);
    },

    /**
     * Единая точка изменения баланса — баланс и история визитов всегда
     * пишутся вместе, чтобы они не разъезжались.
     * kind: 'accrual' | 'redeem' | 'order'
     */
    applyTransaction: function (id, tx) {
      var list = readCustomers();
      var customer = list.filter(function (c) { return c.id === id; })[0];
      if (!customer) return fail('Гость не найден.');

      var kind = tx && tx.kind;
      var earn = Math.round(Number(tx && tx.earn) || 0);
      var spend = Math.round(Number(tx && tx.spend) || 0);
      var check = Math.round((Number(tx && tx.check) || 0) * 100) / 100;

      if (earn < 0 || spend < 0) return fail('Количество бонусов не может быть отрицательным.');
      if (!earn && !spend && kind !== 'order') return fail('Укажите количество бонусов.');

      var balance = Number(customer.bonus) || 0;
      if (spend > balance) {
        return fail('Недостаточно бонусов: на балансе ' + balance + ', списывается ' + spend + '.');
      }

      customer.bonus = balance + earn - spend;
      if (!Array.isArray(customer.visits)) customer.visits = [];
      customer.visits.unshift({
        id: uid('visit'),
        ts: nowIso(),
        kind: kind === 'order' ? 'order' : (kind === 'redeem' ? 'redeem' : 'accrual'),
        check: check,
        earn: earn,
        spend: spend,
        balanceAfter: customer.bonus,
        items: (tx && tx.items) || [],
        note: String((tx && tx.note) != null ? tx.note : '').trim()
      });

      driverWrite(KEYS.CUSTOMERS, list);
      events.log('loyalty.' + (kind || 'accrual'), {
        customerId: id, name: customer.name, earn: earn, spend: spend, check: check
      });
      return ok(customer);
    },

    accrue: function (id, points, note) {
      return customers.applyTransaction(id, { kind: 'accrual', earn: points, note: note });
    },

    redeem: function (id, points, note) {
      return customers.applyTransaction(id, { kind: 'redeem', spend: points, note: note });
    }
  };

  /* ──────────────────────── лог аналитики ───────────────────────── */

  function readEvents() {
    var list = driverRead(KEYS.EVENTS, []);
    return Array.isArray(list) ? list : [];
  }

  var events = {
    /** Синхронный fire-and-forget: лог не должен ронять пользовательское действие. */
    log: function (type, payload) {
      try {
        var list = readEvents();
        list.unshift({ id: uid('evt'), type: type, payload: payload || {}, ts: nowIso() });
        if (list.length > EVENTS_LIMIT) list = list.slice(0, EVENTS_LIMIT);
        driverWrite(KEYS.EVENTS, list);
      } catch (err) {
        console.warn('[analytics] событие не записано:', err);
      }
    },

    list: function (limit) {
      var list = readEvents();
      return ok(limit ? list.slice(0, limit) : list);
    },

    clear: function () {
      driverWrite(KEYS.EVENTS, []);
      return ok([]);
    }
  };

  /* ──────────────────── заказ: сквозная операция ─────────────────── */

  /**
   * Проведение заказа: пишет событие в аналитику и, если заказ привязан
   * к гостю, — начисляет/списывает бонусы и добавляет визит.
   */
  function submitOrder(order) {
    var items = (order && order.items) || [];
    if (!items.length) return fail('Заказ пуст.');

    var total = 0;
    items.forEach(function (line) {
      total += (Number(line.price) || 0) * (Number(line.qty) || 0);
    });
    total = Math.round(total * 100) / 100;

    var spend = Math.round(Number(order.spend) || 0);
    if (spend > total) return fail('Списать бонусов больше суммы заказа нельзя.');

    var payable = Math.round((total - spend) * 100) / 100;
    var currentMeta = readMeta();
    var earn = order.customerId
      ? Math.floor(payable * (Number(currentMeta.bonusRate) || 0) / 100)
      : 0;

    var receipt = {
      id: uid('order'),
      ts: nowIso(),
      total: total,
      spend: spend,
      payable: payable,
      earn: earn,
      customerId: order.customerId || null,
      items: items.map(function (line) {
        return { id: line.id, name: line.name, price: line.price, qty: line.qty };
      })
    };

    var step = order.customerId
      ? customers.applyTransaction(order.customerId, {
          kind: 'order',
          check: payable,
          earn: earn,
          spend: spend,
          items: receipt.items,
          note: 'Заказ на ' + payable
        })
      : Promise.resolve(null);

    return step.then(function (customer) {
      events.log('order.create', {
        orderId: receipt.id,
        total: total,
        payable: payable,
        positions: items.length,
        units: items.reduce(function (sum, l) { return sum + (Number(l.qty) || 0); }, 0),
        customerId: receipt.customerId,
        earn: earn,
        spend: spend
      });
      receipt.customer = customer;
      return receipt;
    });
  }

  /* ───────────────────────── экспорт / импорт ───────────────────── */

  function exportAll() {
    return ok({
      schemaVersion: SCHEMA_VERSION,
      exportedAt: nowIso(),
      restaurant_meta: readMeta(),
      menu_items: readMenu(),
      loyalty_customers: readCustomers(),
      analytics_events: readEvents()
    });
  }

  function importAll(dump, options) {
    if (!dump || typeof dump !== 'object' || Array.isArray(dump)) {
      return fail('Файл не похож на выгрузку: ожидается JSON-объект.');
    }

    var known = ['restaurant_meta', 'menu_items', 'loyalty_customers', 'analytics_events'];
    var present = known.filter(function (k) { return dump[k] !== undefined; });
    if (!present.length) {
      return fail('В файле нет ни одного известного ключа (' + known.join(', ') + ').');
    }

    var arrays = ['menu_items', 'loyalty_customers', 'analytics_events'];
    for (var i = 0; i < arrays.length; i++) {
      var key = arrays[i];
      if (dump[key] !== undefined && !Array.isArray(dump[key])) {
        return fail('Ключ "' + key + '" должен быть массивом.');
      }
    }
    if (dump.restaurant_meta !== undefined &&
        (typeof dump.restaurant_meta !== 'object' || dump.restaurant_meta === null || Array.isArray(dump.restaurant_meta))) {
      return fail('Ключ "restaurant_meta" должен быть объектом.');
    }

    var merge = !!(options && options.merge);

    if (dump.restaurant_meta) {
      var nextMeta = merge ? readMeta() : clone(DEFAULT_META);
      Object.keys(dump.restaurant_meta).forEach(function (k) { nextMeta[k] = dump.restaurant_meta[k]; });
      nextMeta.schemaVersion = SCHEMA_VERSION;
      if (!nextMeta.createdAt) nextMeta.createdAt = nowIso();
      driverWrite(KEYS.META, nextMeta);
    }

    function mergeById(existing, incoming) {
      if (!merge) return incoming;
      var byId = {};
      var out = [];
      existing.concat(incoming).forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        var id = item.id || uid('imp');
        item.id = id;
        if (byId[id] === undefined) { byId[id] = out.length; out.push(item); }
        else { out[byId[id]] = item; }
      });
      return out;
    }

    if (dump.menu_items) driverWrite(KEYS.MENU, mergeById(readMenu(), dump.menu_items));
    if (dump.loyalty_customers) driverWrite(KEYS.CUSTOMERS, mergeById(readCustomers(), dump.loyalty_customers));
    if (dump.analytics_events) {
      driverWrite(KEYS.EVENTS, mergeById(readEvents(), dump.analytics_events).slice(0, EVENTS_LIMIT));
    }

    events.log('settings.import', { keys: present, mode: merge ? 'merge' : 'replace' });
    return ok({ keys: present, merge: merge });
  }

  function clearAll() {
    Object.keys(KEYS).forEach(function (name) {
      try { global.localStorage.removeItem(KEYS[name]); } catch (err) { /* ignore */ }
      delete memory[KEYS[name]];
    });
    return ok(true);
  }

  /**
   * Сводка по хранилищу для раздела «Настройки»: сколько записей и байт
   * лежит под каждым ключом. Живёт здесь, чтобы модули не обращались
   * к localStorage напрямую в обход слоя данных.
   */
  function inspect() {
    var rows = Object.keys(KEYS).map(function (name) {
      var key = KEYS[name];
      var raw = '';

      if (persistent) {
        try { raw = global.localStorage.getItem(key) || ''; } catch (err) { raw = ''; }
      } else if (memory[key] !== undefined) {
        raw = JSON.stringify(memory[key]);
      }

      var row = { key: key, bytes: raw.length * 2, records: null, kind: 'empty' };
      if (!raw) return row;

      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          row.kind = 'list';
          row.records = parsed.length;
        } else if (parsed && typeof parsed === 'object') {
          row.kind = 'object';
          row.records = Object.keys(parsed).length;
        }
      } catch (err) {
        row.kind = 'broken';
      }
      return row;
    });

    return ok({ persistent: persistent, rows: rows });
  }

  /* ─────────────────────── демо-данные (первый запуск) ───────────── */

  var DEMO_MENU = [
    { name: 'Тартар из говядины', price: 890, category: 'Закуски' },
    { name: 'Сырная тарелка', price: 740, category: 'Закуски' },
    { name: 'Цезарь с цыплёнком', price: 620, category: 'Салаты' },
    { name: 'Салат с креветкой', price: 780, category: 'Салаты', status: 'stop' },
    { name: 'Крем-суп из тыквы', price: 420, category: 'Супы' },
    { name: 'Борщ с говядиной', price: 480, category: 'Супы' },
    { name: 'Стейк рибай', price: 2400, category: 'Горячее' },
    { name: 'Паста карбонара', price: 690, category: 'Горячее' },
    { name: 'Судак на гриле', price: 980, category: 'Горячее' },
    { name: 'Картофель фри', price: 260, category: 'Гарниры' },
    { name: 'Овощи гриль', price: 340, category: 'Гарниры' },
    { name: 'Наполеон', price: 380, category: 'Десерты' },
    { name: 'Чизкейк', price: 400, category: 'Десерты' },
    { name: 'Эспрессо', price: 180, category: 'Напитки' },
    { name: 'Лимонад домашний', price: 290, category: 'Напитки' },
    { name: 'Бокал игристого', price: 550, category: 'Бар' }
  ];

  var DEMO_GUESTS = [
    { name: 'Анна Ковалёва', phone: '79161234567', bonus: 1250 },
    { name: 'Игорь Петров', phone: '79031112233', bonus: 480 },
    { name: 'Мария Соколова', phone: '79267654321', bonus: 90 }
  ];

  function seedDemo() {
    var list = readMenu();
    DEMO_MENU.forEach(function (dish) {
      list.push({
        id: uid('dish'),
        name: dish.name,
        price: dish.price,
        category: dish.category,
        status: dish.status || 'active',
        description: '',
        createdAt: nowIso(),
        updatedAt: nowIso()
      });
    });
    driverWrite(KEYS.MENU, list);

    var guests = readCustomers();
    DEMO_GUESTS.forEach(function (guest) {
      guests.push({
        id: uid('guest'),
        name: guest.name,
        phone: guest.phone,
        bonus: guest.bonus,
        note: '',
        createdAt: nowIso(),
        visits: []
      });
    });
    driverWrite(KEYS.CUSTOMERS, guests);

    events.log('system.seed', { menu: DEMO_MENU.length, guests: DEMO_GUESTS.length });
  }

  /** Вызывается один раз при старте приложения. */
  function init() {
    var current = readMeta();
    var firstRun = !current.seeded && !readMenu().length && !readCustomers().length;

    if (firstRun) {
      seedDemo();
      current.seeded = true;
    }
    driverWrite(KEYS.META, current);
    return ok(current);
  }

  /** Заново залить демо-данные поверх пустого хранилища. */
  function resetToDemo() {
    return clearAll().then(function () {
      var fresh = clone(DEFAULT_META);
      fresh.createdAt = nowIso();
      fresh.seeded = true;
      driverWrite(KEYS.META, fresh);
      seedDemo();
      return fresh;
    });
  }

  /* ──────────────────────────── экспорт API ─────────────────────── */

  global.Store = {
    KEYS: KEYS,
    SCHEMA_VERSION: SCHEMA_VERSION,
    init: init,
    meta: meta,
    menu: menu,
    customers: customers,
    events: events,
    submitOrder: submitOrder,
    exportAll: exportAll,
    importAll: importAll,
    clearAll: clearAll,
    resetToDemo: resetToDemo,
    isPersistent: isPersistent,
    inspect: inspect,
    normalizePhone: normalizePhone,
    uid: uid
  };
})(window);
