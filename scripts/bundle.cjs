'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const root = path.join(__dirname, '..'),
  target = path.join(root, 'build'),
  read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');
const assets = {
  'papaparse.min.js': 'D2009FD09EFAEC312E3174C4B6C91EA9B6BF7896CAB171DE79794D535CB1910A',
  'papaparse-LICENSE.txt': '99AA68E4B42758B09828A46515F70369E5463458AB7A990189F641AF2B8D9B4E',
  'fuse.basic.min.cjs': '408A2B7AF3D63A7AC4169C93D5BA4DD5A2CED22B8F6AF1256616DFAC10653506',
  'fuse.js-LICENSE.txt': 'CC807E3CAA26CDEE316BAB2FF6FDB508A2F619B74959FE59E513EF6E61635EBE',
};
for (const [file, digest] of Object.entries(assets)) {
  const raw = fs.readFileSync(path.join(root, 'vendor', file));
  if (crypto.createHash('sha256').update(raw).digest('hex').toUpperCase() !== digest)
    throw Error('第三方文件校验不匹配 ' + file);
}
const component = (file, variable) =>
  'const ' +
  variable +
  '=(()=>{const module={exports:{}},exports=module.exports;\n' +
  read('vendor/' + file) +
  '\n;return module.exports;})();\n';
const libraries = component('papaparse.min.js', 'QuillCSV') + component('fuse.basic.min.cjs', 'QuillFuse');
const tables = require('../web/import.js');
const icon = 'data:image/svg+xml;base64,' + Buffer.from(read('web/mark.svg')).toString('base64');
const license = [
  read('LICENSE'),
  'Papa Parse 5.7.2',
  read('vendor/papaparse-LICENSE.txt'),
  'Fuse.js 7.5.0 · Copyright (c) 2026 Kiro Risk',
  read('vendor/fuse.js-LICENSE.txt'),
]
  .join('\n\n')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;');
const js = [
  'libraries',
  'rules',
  'adapter',
  'engine',
  'forecast',
  'model',
  'import',
  'radar',
  'radar-ui',
  'workbook',
  'demo',
  'art',
  'school-ui',
  'app',
];
let body = read('web/index.html')
  .replace('<link rel="stylesheet" href="app.css">', () => '<style>' + read('web/app.css') + '</style>')
  .replace('__LICENSE__', () => license)
  .replaceAll('mark.svg', icon);
const hashes = [];
for (const name of js) {
  const source =
    name === 'libraries'
      ? libraries
      : read('web/' + name + '.js')
          .replaceAll('mark.svg', icon)
          .replace('__LICENSE__', () => JSON.stringify(license).slice(1, -1).replaceAll("'", '\\u0027'));
  if (/<\/script/i.test(source)) throw Error('不可内联的脚本 ' + name);
  new (require('node:vm').Script)(source, { filename: name + '.js' });
  hashes.push("'sha256-" + crypto.createHash('sha256').update(source).digest('base64') + "'");
  body = body.replace('<script src="' + name + '.js"></script>', () => '<script>' + source + '</script>');
}
body = body.replace("'self' __SCRIPT__", hashes.join(' '));
if (body.includes('__SCRIPT__') || body.includes('src="app.js"') || !body.includes('MIT License'))
  throw Error('单页生成不完整');
if (body.includes('<script src=') || !body.includes('Apache License')) throw Error('未完成脚本内联或缺许可');
const prepareReader = file => read('native/'+file+'.js')
  .replace(/\/\*ORIGIN\*\/\s*''/, "/*ORIGIN*/''")
  .replace(/\/\*HEADERS\*\/\s*\[\]/, () => JSON.stringify([...tables.header.entries()]));
const reader=prepareReader('read'), watch=prepareReader('watch');
if (!reader.includes("/*BATCH*/''")) throw Error('教务读取缺少批次标记');
if ([reader,watch].some(s=> !s.includes("/*ORIGIN*/''") || s.includes('HEADERS') || !s.includes('"课程序号"')))
  throw Error('教务列名清单没有写入');
fs.mkdirSync(target, { recursive: true });
fs.writeFileSync(path.join(target, 'index.html'), body);
new (require('node:vm').Script)(watch, {filename:'watch.js'});
fs.writeFileSync(path.join(target, 'reader.js'), reader);
fs.writeFileSync(path.join(target, 'watch.js'), watch);
fs.writeFileSync(path.join(target, 'headers.json'), JSON.stringify(Object.fromEntries(tables.header)));
const notices = [
  read('THIRD_PARTY_NOTICES.md'),
  'Papa Parse 5.7.2 · Matthew Holt',
  read('vendor/papaparse-LICENSE.txt'),
  'Fuse.js 7.5.0 · Copyright (c) 2026 Kiro Risk',
  read('vendor/fuse.js-LICENSE.txt'),
].join('\n\n');
fs.writeFileSync(path.join(target, 'ThirdParty-LICENSES.txt'), notices);
console.log('已生成离线单页和只读表格脚本。');
