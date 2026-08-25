/* Собирает страницу примера для каталога блоков.
 *
 * Исходный demo/index.html работает только по http: он импортирует
 * organza-veils.js как ES-модуль и грузит текстуры по относительным путям, а
 * браузер с file:// такое запрещает. Поэтому модуль вшивается в страницу
 * кодом, а текстуры кладутся файлами рядом (почему не в base64 — ниже).
 *
 * Собирать ПОСЛЕ КАЖДОЙ правки блока — на деплое это не делается:
 *   node database/fragments/organza-veils/demo/build-preview.mjs
 */

import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const block = resolve(here, '..');
const root = resolve(here, '../../../..');
const target = resolve(root, 'public/fragment-previews/organza-veils.html');
const assetsDir = resolve(root, 'public/fragment-previews/organza-veils');

const IMPORT = "import { initOrganzaVeils, FABRIC } from './organza-veils.js'";

let html = readFileSync(resolve(here, 'index.html'), 'utf8');

if (!html.includes(IMPORT)) {
    // Молча собрать страницу без модуля — худший исход: пример откроется
    // пустым, и причину будут искать в блоке, а не в этом скрипте.
    console.error('Не нашёл строку импорта в demo/index.html — она изменилась, поправь build-preview.mjs.');
    process.exit(1);
}

// Модуль вставляем телом: убираем только слово export, всё остальное как есть.
const moduleSrc = readFileSync(resolve(block, 'organza-veils.js'), 'utf8')
    .replace(/^export /gm, '');

html = html.replace(IMPORT, moduleSrc);

// Текстуры кладём файлами рядом со страницей, а не вшиваем в base64.
//
// Соблазн вшить был: тогда страница открывается откуда угодно, даже с диска.
// Но base64 раздувает её с 4 КБ до 1.3 МБ, и КАЖДАЯ пересборка кладёт в
// репозиторий новый мегабайтный блоб, который вдобавок не жмётся. Файлами это
// 390 КБ двоичных данных один раз, а правки блока меняют только лёгкий HTML.
//
// Расплата честная: страница работает по http (панель каталога и «на весь
// экран» — именно http), но не открывается двойным кликом с диска. Для
// WebGL это всё равно так: браузер не пускает текстуру с file:// в шейдер.
mkdirSync(assetsDir, { recursive: true });
for (const name of ['veil-1', 'veil-2']) {
    copyFileSync(resolve(block, `${name}.webp`), resolve(assetsDir, `${name}.webp`));
    html = html.split(`'./${name}.webp'`).join(`'organza-veils/${name}.webp'`);
}

if (html.includes('./veil-')) {
    console.error('В странице остались ссылки на текстуры файлами — проверь, как они записаны в демо.');
    process.exit(1);
}

// Общий файл каталога: тонкий скроллбар вместо системного.
html = html.replace('</title>', '</title>\n<link rel="stylesheet" href="_base.css">');

writeFileSync(target, html, 'utf8');
console.log('Готово:', target, `(${Math.round(html.length / 1024)} КБ)`);
