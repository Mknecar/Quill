/* 仅读取工作表缓存值。无宏、无公式求值、无需外部服务。 */
const Workbook = (() => {
  'use strict';
  const max = 12 * 1024 * 1024;
  const check = (b, msg = '无法读取此工作簿，请另存为 .xlsx 或直接复制表格') => {
    if (!b) throw Error(msg);
  };
  const decode = (a) => new TextDecoder('utf-8', { fatal: true }).decode(a);
  function text(a) {
    try {
      return decode(a);
    } catch {
      return new TextDecoder('gb18030').decode(a);
    }
  }
  const table = Array.from({ length: 256 }, (_, i) => {
    for (let n = 0; n < 8; n++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
    return i >>> 0;
  });
  function crc(a) {
    let x = -1;
    for (const b of a) x = table[(x ^ b) & 255] ^ (x >>> 8);
    return (x ^ -1) >>> 0;
  }
  async function unzip(buf) {
    const b = new Uint8Array(buf),
      v = new DataView(buf),
      u = (i) => v.getUint16(i, true),
      d = (i) => v.getUint32(i, true);
    check(b.length <= max && b.length >= 22);
    let i = b.length - 22;
    while (i >= 0 && b.length - i < 65560 && d(i) !== 0x06054b50) i--;
    check(i >= 0 && d(i) === 0x06054b50 && u(i + 10) <= 2000);
    const count = u(i + 10),
      entries = new Map();
    i = d(i + 16);
    for (let j = 0; j < count; j++) {
      check(d(i) === 0x02014b50);
      const name = decode(b.slice(i + 46, i + 46 + u(i + 28)));
      if (
        /^xl\/(?:sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)$/.test(
          name
        )
      ) {
        check(!entries.has(name));
        entries.set(name, {
          method: u(i + 10),
          size: d(i + 24),
          packed: d(i + 20),
          offset: d(i + 42),
          crc: d(i + 16),
        });
      }
      i += 46 + u(i + 28) + u(i + 30) + u(i + 32);
    }
    return async (name) => {
      const entry = entries.get(name);
      if (!entry) return null;
      const { method, size, packed, offset, crc: expected } = entry;
      check(
        size <= max && d(offset) === 0x04034b50 && !(u(offset + 6) & 1),
        '工作表过大或已加密，请复制所需区域'
      );
      const start = offset + 30 + u(offset + 26) + u(offset + 28);
      check(start + packed <= b.length);
      const block = b.subarray(start, start + packed);
      let out;
      if (method === 0) out = block;
      else {
        check(
          method === 8 && typeof DecompressionStream !== 'undefined',
          '当前浏览器不支持此工作簿，请直接粘贴表格'
        );
        const reader = new Blob([block])
          .stream()
          .pipeThrough(new DecompressionStream('deflate-raw'))
          .getReader();
        out = new Uint8Array(size);
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (n + value.length > size) {
            await reader.cancel();
            throw Error('工作簿数据长度异常');
          }
          out.set(value, n);
          n += value.length;
        }
        check(n === size);
      }
      check(out.length === size && crc(out) === expected, '工作簿校验失败，请重新导出');
      const s = decode(out);
      check(!/<!DOCTYPE|<!ENTITY/i.test(s));
      const doc = new DOMParser().parseFromString(s, 'application/xml');
      check(!doc.querySelector('parsererror'));
      return doc;
    };
  }
  const nodes = (el, name) => Array.from(el?.getElementsByTagNameNS('*', name) || []);
  const rich = (el) =>
    nodes(el, 't')
      .map((x) => x.textContent)
      .join('');
  async function open(buf) {
    const read = await unzip(buf),
      book = await read('xl/workbook.xml'),
      rel = await read('xl/_rels/workbook.xml.rels');
    const ids = new Map(
      nodes(rel, 'Relationship').map((x) => [x.getAttribute('Id'), x.getAttribute('Target')])
    );
    const sheets = nodes(book, 'sheet')
      .filter((e) => !e.getAttribute('state') || e.getAttribute('state') === 'visible')
      .map((e) => {
        const target = ids.get(e.getAttribute('r:id')) || '';
        return {
          name: e.getAttribute('name'),
          path: target.startsWith('/xl/') ? target.slice(1) : 'xl/' + target,
        };
      })
      .filter((s) => /^xl\/worksheets\/sheet\d+\.xml$/.test(s.path));
    check(sheets.length, '没有可读取的可见工作表');
    const strings = nodes(await read('xl/sharedStrings.xml'), 'si').map(rich);
    async function rows(idx) {
      const sheet = await read(sheets[idx].path);
      check(sheet);
      const rows = [];
      for (const row of nodes(sheet, 'row')) {
        const cells = [];
        for (const cell of nodes(row, 'c')) {
          const l = (cell.getAttribute('r') || '').match(/^[A-Z]+/);
          const index = l
            ? Array.from(l[0]).reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1
            : cells.length;
          const v = nodes(cell, 'v')[0]?.textContent ?? '',
            t = cell.getAttribute('t');
          const value = t === 's' ? strings[+v] : t === 'inlineStr' ? rich(cell) : v;
          if (!value) continue;
          check(index < 320, '列数过多，请复制需要的课程列');
          while (cells.length < index) cells.push('');
          cells[index] = String(value).trim();
        }
        if (cells.length) rows.push(cells);
        check(rows.length <= 20050, '工作表太长，请分批导入');
      }
      return rows;
    }
    return { sheets, rows };
  }
  return { open, text, max };
})();
