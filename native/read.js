/* 只由已授权窗口的「读取本页」调用。拒绝未绑定来源、登录表单和跨域子页面。 */
(() => {
  'use strict';
  const allowed = /*ORIGIN*/ '';
  if (!allowed || location.origin !== allowed || location.protocol !== 'https:') return [];
  const batch = /*BATCH*/'';
  const fields = new Map(/*HEADERS*/ []);
  const key = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s*_：:]/g, '')
      .replace(/\((学分|分|人|必填|可选|中文|门|points?|units?)\)/g, '');
  const visible = (e) =>
    e && e.getClientRects().length && !e.closest('[hidden],[aria-hidden=true],[inert]') &&
    e.ownerDocument.defaultView.getComputedStyle(e).visibility === 'visible' &&
    (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  const text = (e) =>
    visible(e) && !e.querySelector('input,textarea,select,[contenteditable=true]')
      ? String(e.innerText || '')
          .trim()
          .slice(0, 550)
      : '';
  const hasLogin = (doc) =>
    /\/(?:login|sign-?in|authserver|cas\/login|oauth|sso)(?:[./]|$)/i.test(doc.location.pathname) ||
    Array.from(doc.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')).some(visible);
  if (hasLogin(document)) return [];
  const allowedGuess = (s) =>
    /^(课程|教学班|任课|授课|学分|上课|建议学期|课表|投分|平台|选课方式|选课规则|单课|course|credit|instruct|section|platform|module|semester|lecturer|teaching|subject)/i.test(
      s
    ) &&
    !/学号|学生|名单|证件|身份证|电话|联系|手机|邮箱|密码|姓名|住址|民族|出生|考生号|证号|账号|账户|一卡通|序列号|微信|性别|student|user|name.*id|passport|password|mail|phone|address|cookie|token|session|secret|login|identity|@|\d{5,}/i.test(
      s
    );
  const out = [],
    seen = new Set();
  let remaining = 3000,
    chars = 0,
    visited = 0;
  function cells(r) {
    if (r.cells) return Array.from(r.cells).slice(0, 160);
    return Array.from(r.querySelectorAll('[role=columnheader],[role=gridcell],[role=cell]'))
      .filter((c) => c.closest('[role=row]') === r)
      .slice(0, 160);
  }
  function header(rows) {
    for (const [idx, r] of rows.slice(0, 8).entries()) {
      const values = cells(r).map((c) =>
          text(c)
            .replace(/\s*\n\s*/g, '')
            .slice(0, 60)
        ),
        names = values.map(key);
      const roles = names.map((n) => fields.get(n) || ''),
        known = (k) => roles.includes(k);
      const course =
        (known('code') || known('section')) &&
        (known('name') || known('credit') || known('teacher') || known('min') || known('exam'));
      const rule = known('pool') && known('method');
      const approx =
        names.filter((n) => allowedGuess(n)).length >= 2 &&
        names.some((n) => /^(?:课程|教学班|course|subject|module|section)/.test(n));
      if (!rule && !course && !approx) continue;
      if (
        !rule &&
        !names.some((n) =>
          /课程|课号|课名|学分|学期|课序|教学|任课|上课|选课|授课|权重|course|section|module|subject|credit|instruct|semester|^crn$|^kch/.test(
            n
          )
        )
      )
        continue;
      const indexes = names.map((n, i) => (roles[i] || allowedGuess(n) ? i : -1)).filter((i) => i >= 0);
      if (indexes.length >= 2) return { values, names, roles, idx, indexes };
    }
    return null;
  }
  function consume(h, rows, source) {
    const { values, names, roles, indexes } = h;
    const legacy = allowed === 'https://eams.uestc.edu.cn' && location.pathname.startsWith('/eams/');
    const audit = legacy && names.includes('完成学分') && names.includes('通过否') && names.includes('代码');
    const plan =
      legacy &&
      names.includes('课程类别') &&
      names.includes('课程代码') &&
      !roles.includes('section') &&
      names.some((s) => /学期/.test(s));
    const first = audit
      ? ['课程代码', '课程名称', '学分', '通过否', '备注']
      : plan
        ? ['课程代码', '课程名称', '学分', '建议学期', '课程性质', '模块']
        : indexes.map((i) => values[i]);
    const results = [first],
      pending = [];
    for (const row of rows) {
      if (!remaining || chars >= 2600000) break;
      if (!visible(row)) continue;
      let expanded = [],
        i = 0;
      const advance = () => {
        while (pending[i]?.left) {
          expanded[i] = pending[i].el;
          pending[i].left--;
          i++;
        }
      };
      for (const cell of cells(row)) {
        advance();
        for (let j = 0; j < Math.min(80, cell.colSpan || 1) && i < 160; j++) {
          expanded[i] = cell;
          if (cell.rowSpan > 1) pending[i] = { el: cell, left: cell.rowSpan - 1 };
          i++;
        }
      }
      advance();
      // 已选列表仍要导入正式课，但它的名额不能用来判断能否补选。
      const elected = !!row.closest('#electedLessonList');
      const val = (i) => elected && ['load', 'registered', 'left'].includes(roles[i]) ? '' : text(expanded[i]);
      let parsed;
      if (audit && expanded.length === 8) {
        if (!/^[a-z]\d{7}$/i.test(val(1))) continue;
        parsed = [val(1), val(2).split('\n')[0], val(3), val(6), /在读|在修/.test(val(7)) ? '在修' : ''];
      } else if (plan) {
        const at = names.indexOf('课程代码');
        let k = at;
        if (!/^[a-z]\d{7}$/i.test(val(k))) k = expanded.findIndex((_, i) => /^[a-z]\d{7}$/i.test(val(i)));
        if (k < 0) continue;
        const group = val(names.indexOf('课程类别'));
        parsed = [
          val(k),
          val(k + 1).split('\n')[0],
          val(k + 2),
          val(names.findIndex((x) => /学期/.test(x))) || val(k + 7),
          val(roles.indexOf('type')) || val(k + 8),
          group.length <= 60 ? group : '',
        ];
      } else {
        // 未识别的列从不进入结果。省略隐藏列的内容，但保留列对齐。
        if (expanded.length !== values.length) continue;
        parsed = indexes.map((i) =>
          roles[i] === 'memo' ? (/在读|在修/.test(val(i)) ? '在修' : '') : val(i)
        );
      }
      if (!parsed.some(Boolean) || parsed.every((s, i) => s === first[i])) continue;
      chars += parsed.reduce((n, v) => n + v.length + 3, 0);
      if (chars >= 2600000) break;
      results.push(parsed);
      remaining--;
    }
    if (results.length > 1) {
      // 原表节点上的临时标记不写入 HTML。换表或内嵌页导航后必须重新读取。
      if (batch) {
        const win = source.ownerDocument.defaultView;
        source[Symbol.for('quill.watch.source')] = {
          id: batch, sheet: out.length, entry: win.navigation?.currentEntry?.id ?? null,
        };
      }
      out.push(results);
    }
  }
  // 教务切换页签时可能短暂保留两张表。不要把未选中的表导入当前批次。
  function inactiveGrid(table) {
    if (allowed !== 'https://eams.uestc.edu.cn' || !table.matches('#electableLessonList,#electedLessonList')) return false;
    const panel = table.closest('div.electTabPanel');
    if (!panel) return false;
    const tabs = panel.querySelectorAll(':scope > div.electTabsBar > div.electTab');
    if (!tabs.length) return false;
    const wanted = table.id === 'electableLessonList' ? '可选课程' : '已选课程';
    const selected = [...tabs].filter(t => t.classList.contains('electTabSelected'));
    return selected.length !== 1 || selected[0].getAttribute('aria-selected') === 'false' ||
      [...tabs].some(t => t !== selected[0] && t.getAttribute('aria-selected') === 'true') ||
      key(text(selected[0])).replace(/\(\d+\)$/, '') !== wanted;
  }
  function collect(doc, depth = 0) {
    if (depth > 3 || !remaining || hasLogin(doc) || doc.location.origin !== allowed) return;
    const query = 'table,[role=table],[role=grid]';
    for (const table of doc.querySelectorAll(query)) {
      if (!remaining || out.length >= 12 || chars >= 2600000 || ++visited > 120) return;
      if (!visible(table) || inactiveGrid(table) || seen.has(table)) continue;
      if (table.querySelector('table') && table.tagName === 'TABLE') continue;
      let rows = table.rows
        ? Array.from(table.rows).slice(0, remaining + 10)
        : Array.from(table.querySelectorAll('[role=row]'))
            .filter((r) => r.closest(query) === table)
            .slice(0, remaining + 10);
      if (!rows.length) continue;
      let h = header(rows);
      // 一些表格控件把表头和数据放在两张相邻表中。只在同一控件内配对。
      const wrapper = table.closest(
        '.el-table,.ant-table,.vxe-table,.layui-table-view,.ivu-table,.arco-table,.t-table'
      );
      if (h && rows.length === h.idx + 1 && wrapper) {
        const body = Array.from(wrapper.querySelectorAll('table')).find(
          (t) =>
            t !== table &&
            visible(t) &&
            t.rows.length &&
            !t.querySelector('th') &&
            cells(t.rows[0]).length === h.values.length
        );
        if (body) {
          seen.add(body);
          rows = rows.concat(Array.from(body.rows).slice(0, remaining));
        }
      }
      if (h) consume(h, rows.slice(h.idx + 1), table);
    }
    for (const frame of doc.querySelectorAll('iframe,frame')) {
      try {
        if (visible(frame) && frame.contentDocument && frame.contentWindow.location.origin === allowed)
          collect(frame.contentDocument, depth + 1);
      } catch {}
    }
  }
  collect(document);
  return out;
})();
