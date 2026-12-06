// build-material.mjs —— 生成软著《程序鉴别材料》HTML（完整版 / 前30页 / 后30页）
// 用法：node build-material.mjs
// 版式：A4 210×296.8mm，正文区左右各 18mm、上 14mm，行高 5.3mm 仿宋 9pt，
//       每页最多 50 个行 div（文件标题占 1 个 div、显示两行高），长行按 104 半角宽折行、续行缩进 8 空格。

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// 收录顺序即材料中的编号顺序
const FILES = [
  'index.html',
  'version.html',
  'css/style.css',
  'js/icons.js',
  'js/svg-icons.js',
  'js/storage.js',
  'js/ui.js',
  'js/about-content.js',
  'js/dashboard.js',
  'js/record.js',
  'js/names.js',
  'js/tools.js',
  'js/accounts.js',
  'js/stats.js',
  'js/manage.js',
  'js/settings.js',
  'js/about.js',
  'js/app.js'
];

const TITLE = 'ModWalletDiary钱包日记 V1.0.0';
const MAXW = 104;      // 单行最大显示宽度（全角记 2、半角记 1）
const INDENT = '        '; // 折行续行的缩进
const PER_PAGE = 50;   // 每页最多行 div 数

const esc = (s) => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#x27;');

const dw = (ch) => (ch.codePointAt(0) > 127 ? 2 : 1);
const widthOf = (s) => { let w = 0; for (const ch of s) w += dw(ch); return w; };

// 超宽行折成多行，续行加 8 空格缩进
function wrap(line) {
  if (widthOf(line) <= MAXW) return [line];
  const out = [];
  let cur = '';
  let w = 0;
  for (const ch of line) {
    const cw = dw(ch);
    if (w + cw > MAXW && cur) {
      out.push(cur);
      cur = INDENT;
      w = INDENT.length;
    }
    cur += ch;
    w += cw;
  }
  if (cur) out.push(cur);
  return out;
}

// 1) 把 18 个源文件拆成「行 div」序列，文件开头插入标题
const items = [];
FILES.forEach((file, i) => {
  items.push({ title: true, text: `${i + 1}. ${file}` });
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^\uFEFF/, '');
  for (const line of src.split(/\r?\n/)) {
    if (!line.trim()) continue;          // 空行不占页，与原版材料一致
    for (const seg of wrap(line)) items.push({ title: false, text: seg });
  }
});

// 2) 按每页 50 个 div 分页
const pages = [];
for (let i = 0; i < items.length; i += PER_PAGE) pages.push(items.slice(i, i + PER_PAGE));

// 3) 渲染
const STYLE = `@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: FangSong, 仿宋, FangSong_GB2312, STFangSong, serif; color: #000; }
.sheet { width: 210mm; height: 296.8mm; position: relative; overflow: hidden;
         page-break-after: always; box-sizing: border-box; background: #fff; }
.sheet:last-child { page-break-after: auto; }
.code { position: absolute; left: 18mm; right: 18mm; top: 14mm; }
.ln { height: 5.3mm; line-height: 5.3mm; font-size: 9pt; white-space: pre; }
.ln.title { font-size: 16pt; font-weight: normal;
            height: 10.6mm; line-height: 13.5mm; letter-spacing: 0; }
.foot { position: absolute; left: 18mm; right: 18mm; bottom: 9mm;
        font-size: 8pt; display: flex; justify-content: space-between; }
@media screen {
  body { background: #5a5f6a; padding: 24px 0; }
  .sheet { margin: 0 auto 24px; box-shadow: 0 3px 14px rgba(0,0,0,.45); }
}
@media print {
  body { background: #fff; padding: 0; }
  .sheet { margin: 0; box-shadow: none; }
}`;

function render(sheetList, totalLabel, pageTitle) {
  const body = sheetList.map((sheet, i) => {
    const lines = sheet.map((it) => it.title
      ? `<div class="ln title">${esc(it.text)}</div>`
      : `<div class="ln">${esc(it.text)}</div>`).join('\n');
    const foot = `<div class="foot"><span>${TITLE}&nbsp;&nbsp;程序鉴别材料</span><span>第 ${i + 1} 页&nbsp;&nbsp;共 ${totalLabel} 页</span></div>`;
    return `<div class="sheet">\n<div class="code">\n${lines}\n</div>\n${foot}\n</div>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${pageTitle}</title>
<style>
${STYLE}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

const total = pages.length;
const totalLabel = String(total);
const write = (name, html) => {
  fs.writeFileSync(path.join(ROOT, name), html, 'utf8');
  console.log(`${name}  共 ${html.split('<div class="sheet">').length - 1} 页  ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
};

write('程序鉴别材料_完整版.html', render(pages, totalLabel, `${TITLE} 程序鉴别材料（完整源代码）`));

// 前 30 页 / 后 30 页：页码各自从 1 重排
const head = pages.slice(0, 30);
const tail = pages.slice(Math.max(0, total - 30));
write('程序鉴别材料_前30页.html', render(head, String(head.length), `${TITLE} 程序鉴别材料（前30页）`));
write('程序鉴别材料_后30页.html', render(tail, String(tail.length), `${TITLE} 程序鉴别材料（后30页）`));
console.log('完成，全部为离线 HTML，用浏览器打开后 Ctrl+P 打印为 PDF。');