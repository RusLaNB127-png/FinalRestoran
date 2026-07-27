/**
 * build.js — собирает проект в один самодостаточный HTML-файл.
 *
 *   node build.js
 *   → dist/restaurant-dashboard.html
 *
 * Берёт index.html и подставляет содержимое css/styles.css и всех js/*.js
 * прямо в разметку. Результат открывается двойным кликом и работает без
 * соседних файлов — удобно переслать или показать.
 *
 * Разработка ведётся в исходниках; собранный файл — артефакт, его не правят.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'restaurant-dashboard.html');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

/** В инлайн-скрипте последовательность </script> закрыла бы тег раньше времени. */
function guard(code, source) {
  if (/<\/script/i.test(code)) {
    throw new Error('В ' + source + ' встречается "</script" — инлайн сломается.');
  }
  return code;
}

let html = read('index.html');
const inlined = [];

// <link rel="stylesheet" href="css/styles.css"> → <style>…</style>
html = html.replace(
  /[ \t]*<link[^>]*href="([^"]+\.css)"[^>]*>/g,
  (match, href) => {
    inlined.push(href);
    return '  <style>\n' + read(href).trimEnd() + '\n  </style>';
  }
);

// <script src="js/*.js"></script> → <script>…</script>
html = html.replace(
  /[ \t]*<script src="([^"]+\.js)"><\/script>/g,
  (match, src) => {
    inlined.push(src);
    return '  <script>\n' + guard(read(src), src).trimEnd() + '\n  </script>';
  }
);

const banner = '<!-- Собрано из исходников: node build.js — правьте index.html, css/ и js/, не этот файл. -->\n';
html = html.replace(/^<!doctype html>/i, '<!doctype html>\n' + banner.trimEnd());

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, html, 'utf8');

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log('Собрано: ' + path.relative(ROOT, OUT_FILE) + ' (' + kb + ' КБ)');
console.log('Встроено ' + inlined.length + ' файлов: ' + inlined.join(', '));

if (/<link[^>]+href="[^"]+\.css"/.test(html) || /<script src="/.test(html)) {
  console.error('ВНИМАНИЕ: в результате остались внешние ссылки.');
  process.exit(1);
}
