/* 只把 Chrono 的网页运行文件同步到 iOS 的 www/，避免把 node_modules / exe 打进 App */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..', 'chrono');
const dst = path.join(here, 'www');
const files = [
  'index.html', 'styles.css', 'app.js',
  'calendar-lunar.js', 'nlp-reminder.js', 'ringtone.js', 'chrono-mobile.js'
];

fs.mkdirSync(dst, { recursive: true });
for (const f of files) {
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
// 清理旧资源（防止 node_modules 等误留）
for (const name of fs.readdirSync(dst)) {
  if (!files.includes(name)) fs.rmSync(path.join(dst, name), { recursive: true, force: true });
}
console.log('已同步', files.length, '个网页文件到 www/');
