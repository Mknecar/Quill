/* Quill 教务跟随。每次由宿主按当前窗口授权注入。 */
(req => {
  'use strict';
  const allowed = /*ORIGIN*/ '';
  const headers = new Map(/*HEADERS*/ []);
  const result = (state, items = []) => ({ state, items });
  const tableSelector = 'table,[role=table],[role=grid]';
  const marker = 'data-quill-watch-highlight';
  const markKey = Symbol.for('quill.watch.mark');
  const waitKey = Symbol.for('quill.watch.query');
  const queryInterval = 5000;
  const queryTimeout = 12000;
  const settleTime = 500;
  const fields = ['section', 'name', 'teacher', 'time', 'campus', 'term', 'year', 'code'];
  const counts = ['left', 'registered', 'capacity', 'load'];
  const supplementalHeaders = new Map(Object.entries({
    academicYear: 'year', schoolYear: 'year', courseSection: 'section', sectionCode: 'section',
    remainingSeats: 'left', seatsRemaining: 'left', seatsLeft: 'left',
    enrollmentCapacity: 'capacity', sectionCapacity: 'capacity',
  }).map(([label, role]) => [label.toLowerCase(), role]));
  const block = '[hidden],[inert],[aria-hidden=true]';
  const busy = '[aria-busy=true],.loading,.loading-mask,.el-loading-mask,.ant-spin-spinning,.skeleton,[role=progressbar]';
  const eams = 'https://eams.uestc.edu.cn';
  const eamsPath = /^\/eams\/(?:stdElectCourse|stdElect|electCourse)(?:!(?:defaultPage|index))?\.action$/;
  const eamsQueryPath = /^\/eams\/(?:stdElectCourse|stdElect|electCourse)!query\.action$/;
  const sectionPattern = /^[A-Z0-9][A-Z0-9._+-]{0,63}$/;
  const key = s => s.normalize('NFKC').toLowerCase()
    .replace(/[\s*_：:]/g, '').replace(/\((学分|分|人|必填|可选|中文|门|points?|units?)\)/g, '');
  const all = (root, query) => Array.from(root.querySelectorAll(query));

  function visible(el) {
    if (!el || !el.getClientRects().length || el.closest(block)) return false;
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    return css.visibility === 'visible' &&
      (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : css.opacity !== '0');
  }

  function text(el) {
    if (!visible(el) || el.querySelector('input,textarea,select,[contenteditable]:not([contenteditable=false])')) return null;
    const value = String(el.innerText ?? '').trim();
    return value.length <= 550 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(value) ? value : null;
  }

  function documents() {
    const docs = [];
    function visit(doc, shown, depth) {
      if (depth > 3 || docs.length >= 40) return false;
      docs.push({ doc, shown: shown && doc.visibilityState === 'visible' });
      for (const frame of all(doc, 'iframe,frame')) {
        const child = frame.contentDocument;
        if (child?.location?.origin === allowed && !visit(child, shown && visible(frame), depth + 1)) return false;
      }
      return true;
    }
    return { docs, complete: visit(document, true, 0) };
  }

  function clearMark(doc) {
    const mark = doc[markKey];
    if (!mark) return;
    mark.observer.disconnect();
    mark.row.removeAttribute(marker);
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(sheet => sheet !== mark.sheet);
    delete doc[markKey];
  }

  function highlight(row) {
    const doc = row.ownerDocument;
    const sheet = new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync('[' + marker + '] > :is(td,th,[role=gridcell],[role=cell]) { outline: 2px solid #157a49 !important; outline-offset: -2px !important; }');
    const observer = new doc.defaultView.MutationObserver(() => clearMark(doc));
    doc[markKey] = { row, sheet, observer };
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
    row.setAttribute(marker, '');
    observer.observe(row, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['aria-busy', 'aria-disabled', 'aria-hidden', 'class', 'disabled', 'hidden', 'inert', 'style'],
    });
    row.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
  }

  function waitSeconds(value) {
    let max = -1;
    const raw = value.normalize('NFKC').replace(/\s+/g,'');
    const units = /(?:\d+(?:\.\d+)?(?:毫秒|秒|分钟|小时|seconds?|minutes?|hours?|ms))+/gi;
    for (const part of raw.matchAll(units)) {
      let time = 0;
      for (const m of part[0].matchAll(/(\d+(?:\.\d+)?)(毫秒|秒|分钟|小时|seconds?|minutes?|hours?|ms)/gi)) {
        const scale = /^(?:毫秒|ms)$/i.test(m[2]) ? .001 : /^(?:分钟|minutes?)$/i.test(m[2]) ? 60 :
          /^(?:小时|hours?)$/i.test(m[2]) ? 3600 : 1;
        time += Number(m[1]) * scale;
      }
      max = Math.max(max, Math.min(2147483647, Math.ceil(time)));
    }
    const clock = /(?:倒计时|剩余|等待)[:：]?(?:(\d{1,3}):)?(\d{1,2}):([0-5]\d)(?!\d)/.exec(raw);
    if (clock) max = Math.max(max, Number(clock[1]||0)*3600 + Number(clock[2])*60 + Number(clock[3]));
    return max;
  }

  const challengeFields = 'input[autocomplete=one-time-code],input[name*=captcha i],input[id*=captcha i],input[name*=verifycode i],input[id*=verifycode i],input[name*=validatecode i],input[id*=validatecode i],input[aria-label*="验证码"],input[placeholder*="验证码"]';
  function challengeField(el) {
    if (el.matches(challengeFields)) return true;
    const refs = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    return [...el.labels || [], ...refs.map(id => el.ownerDocument.getElementById(id))].some(label =>
      /验证码|校验码|图形码|动态码|captcha|verificationcode|securitycode/i.test(key(label?.textContent || '')));
  }

  let limitSeconds = -1;
  function pageState(doc) {
    const any = query => all(doc, query).some(visible);
    if (/\/(?:login|sign-?in|authserver|oauth|sso|cas(?:\/login)?)(?:[./!;]|$)/i.test(doc.location.pathname) ||
        any('input[type=password],form[action*="login" i] input[autocomplete=username]')) return 'login';
    if (/\/(?:429|ratelimit|too-many-requests)(?:[./]|$)/i.test(doc.location.pathname)) return 'limit';
    if (/\/(?:401|403|404|50[0234]|error|unavailable)(?:[./]|$)/i.test(doc.location.pathname)) return 'unavailable';
    const notices = all(doc, 'title,h1,h2,[role=alert],[role=status],.alert,.notice,.error,.loading,body > :is(p,div):not(:has(*)),main > :is(p,div):not(:has(*))')
      .map(el => el.tagName === 'TITLE' ? doc.title : text(el))
      .filter(value => value && value.length <= 180);
    for (const node of doc.body?.childNodes || []) {
      if (node.nodeType === 3 && node.textContent.trim().length <= 180) notices.push(node.textContent.trim());
    }
    const says = pattern => notices.some(value => pattern.test(value));

    if (says(/(?:选课|补选)(?:轮次|时间|阶段|系统)?(?:已结束|已关闭|未开始|暂未开放|尚未开放|已截止|已停止)|不在选课时间|当前没有选课轮次|(?:enrollment|registration|selection)(?: window)? (?:is |has )?(?:closed|ended|not open)/i)) return 'closed';
    if (says(/^(?:HTTP\s*)?(?:401|403|404|50[0234])(?:\b|$)|access denied|service unavailable|bad gateway|server error|internal error|系统错误|系统繁忙|系统维护|服务不可用|访问失败|查询失败|页面不存在|访问被拒绝|没有权限/i)) return 'unavailable';
    if (says(/登录已过期|请(?:重新|先)登录|login required|session expired|sign in to continue/i)) return 'login';
    const limited = notices.filter(value => /(?:^|\b)429(?:\b|$)|too many requests|rate limit|(?:访问|请求|操作|查询|刷新)(?:过于|太|过)?频繁|请勿频繁|限流|(?:请等待|请于)\s*\d+\s*秒后(?:重试|再试|再查询)/i.test(value));
    if (limited.length) {
      for (const message of limited) limitSeconds = Math.max(limitSeconds, waitSeconds(message));
      return 'limit';
    }
    if (all(doc, 'input:not([type=hidden]),textarea').some(el => visible(el) && challengeField(el)) || says(/验证码|人机验证|verify (?:you are|that you are) human|security verification/i) ||
        any('[data-sitekey],[id*=captcha i],[class~=captcha i],iframe[src*=captcha i],iframe[title*=captcha i],dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],.modal,.modal-backdrop,.el-message-box,.ant-modal-wrap,[popover]:popover-open') ||
        any('#electableLessonList :is(a,button,input,[role=button]):active,table :is(a,button,input,[role=button]):active') ||
        any('input[aria-expanded=true],select[aria-expanded=true],[role=combobox][aria-expanded=true],details[open][data-filter]') ||
        (visible(doc.activeElement) && doc.activeElement.matches('input:not([type=button]):not([type=submit]):not([type=reset]),select,textarea,[role=combobox],[contenteditable]:not([contenteditable=false])'))) return 'interacting';
    if (doc.readyState === 'loading' || any(busy) ||
        says(/^(?:加载中|正在加载|查询中|正在查询|正在刷新|请稍候|loading|searching|refreshing|please wait)(?:[.…!！\s]*$)/i)) return 'pending';
    return '';
  }

  function selected(table) {
    const label = /electedlessonlist|selected(?:lesson|course|class)(?:list|table)?|enrolled(?:lesson|course|class)(?:list|table)?|^已选(?:课程|课表|教学班|班次)?$|已选课表|已选课程清单|我的课表|^my(?:courses|schedule)(?:list|table)?$|^selectedcourses$|^enrolledclasses$/i;
    for (let node = table; node && node.tagName !== 'BODY'; node = node.parentElement) {
      const info = [node.id, ...node.classList, node.getAttribute('aria-label') || ''];
      if (info.some(value => label.test(key(value)))) return true;
    }
    const heading = table.previousElementSibling;
    return label.test(key(text(table.caption) || '')) ||
      (/^H[1-6]$/.test(heading?.tagName || '') && label.test(key(text(heading) || '')));
  }

  function rowCells(row) {
    return row.cells ? Array.from(row.cells) : all(row, '[role=columnheader],[role=rowheader],[role=cell],[role=gridcell]')
      .filter(cell => cell.closest('[role=row]') === row);
  }

  const span = cell => [cell.getAttribute('colspan'), cell.getAttribute('rowspan'),
    cell.getAttribute('aria-colspan'), cell.getAttribute('aria-rowspan')].some(value => value !== null && value !== '1');

  // 只识别官方同一面板的页签。说明文字中的同名标签、其他表单和课程行都不是操作入口。
  function gridState(table) {
    if (allowed !== eams || !eamsPath.test(location.pathname) ||
        !eamsPath.test(table.ownerDocument.location.pathname) ||
        !table.matches('div.electTabPanel > div.electTabContent > form#electableLessonListForm > div.grid > table#electableLessonList.gridtable')) return '';
    const pane = table.closest('.electTabPanel');
    const bars = all(pane, ':scope > div.electTabsBar');
    if (bars.length !== 1) return '';
    const tabs = all(bars[0], ':scope > div.electTab');
    if (tabs.length !== 2 || tabs[0].nextElementSibling !== tabs[1] ||
        key(text(tabs[0]) || '') !== '可选课程' || !/^已选课程(?:\(\d+\))?$/.test(key(text(tabs[1]) || ''))) return '';
    return tabs[0].classList.contains('electTabSelected') && !tabs[1].classList.contains('electTabSelected') &&
      tabs[0].getAttribute('aria-selected') !== 'false' && tabs[1].getAttribute('aria-selected') !== 'true'
      ? 'active' : 'inactive';
  }

  function headerEntry(table) {
    if (gridState(table) !== 'active' || table.tHead?.rows.length !== 2) return null;
    const form = table.closest('form'), doc = table.ownerDocument;
    const names = ['no', 'course.name', 'course.credits', 'teachers', 'campus.name', 'electCourseRemark'];
    const inputs = all(table.tHead, 'input');
    if (inputs.length !== names.length || all(doc, '[id=electableLessonListForm]').length !== 1 ||
        all(doc, '[id=electableLessonList]').length !== 1) return null;
    for (const [i, node] of inputs.entries()) {
      const cell = node.closest('th');
      if (!cell || cell.cellIndex !== i || cell.parentElement !== table.tHead.rows[0] ||
          node.name !== 'electableLesson.' + names[i] || node.form !== form ||
          form.elements.namedItem(node.name) !== node || !['text','search'].includes(node.type) ||
          !visible(node) || !enabled(node) || node.readOnly || node.autocomplete === 'one-time-code' ||
          node.hasAttribute('list') || node.getAttributeNames().some(k => /^(?:form|on)/.test(k)) ||
          /验证码|校验码|身份|账号|密码|学号|captcha|verify|password|secret|user|auth/i.test(
            [node.id, node.title, node.placeholder, node.getAttribute('aria-label')].join(' '))) return null;
    }
    if (all(table.tHead.rows[0], 'button,a,textarea,select,[contenteditable=true]').length ||
        /学号|姓名|身份|账号|密码|验证码|student|password|phone|passport/i.test(table.tHead.rows[0].textContent)) return null;
    const titles = rowCells(table.tHead.rows[1]).map(cell => key(text(cell) || ''));
    if (titles.slice(0,6).join('|') !== '课程序号|课程名称|学分|教师|校区|备注' ||
        !titles.includes('已选/上限/剩余') || !titles.includes('课程安排') || !titles.includes('操作')) return null;
    return inputs[0];
  }

  // 只复用用户已填的筛选条件。不得读取、替换或清空任何输入值。
  function headerQuery(list) {
    const field = headerEntry(list);
    if (!field) return null;
    const form = field.form;
    const action = new URL(form.action, list.ownerDocument.baseURI);
    if (action.origin !== eams || action.pathname !== '/eams/index.action' || action.search || action.hash ||
        action.username || action.password || form.method !== 'post' || (form.target && form.target !== '_self') ||
        field.closest('[onkeydown],[onkeyup],[onkeypress],[oninput],[onchange]') ||
        form.querySelector('input[type=submit],input[type=image],button:not([type=button])') ||
        all(form, controls).some(el => visible(el) && queryLabel.test(buttonText(el)))) return null;
    return field;
  }

  function requestList(entry) {
    const win = entry.ownerDocument.defaultView;
    if (entry.matches('input[name="electableLesson.no"]')) {
      const form = entry.form;
      const prevent = e => { if (e.target === form) { e.preventDefault(); e.stopImmediatePropagation(); } };
      form.addEventListener('submit', prevent, true);
      try {
        entry.dispatchEvent(new win.KeyboardEvent('keyup', {
          key:'Enter', code:'Enter', keyCode:13, which:13, bubbles:true, cancelable:true,
        }));
      } finally { form.removeEventListener('submit', prevent, true); }
    } else {
      win.HTMLElement.prototype.click.call(entry);
    }
  }

  function tableShape(table, budget) {
    if (!visible(table) || selected(table) || table.querySelector(tableSelector)) return null;
    const rows = table.rows ? Array.from(table.rows) :
      all(table, '[role=row]').filter(row => row.closest(tableSelector) === table);
    budget.rows -= rows.length;
    if (budget.rows < 0) return null;
    const shown = rows.filter(visible);
    const double = table.tHead?.rows.length === 2;
    if (double && (!headerEntry(table) || shown.shift() !== table.tHead.rows[0])) return null;
    const head = shown.shift();
    if (!head || (table.tHead && (table.tHead.rows.length !== (double ? 2 : 1) || head.parentElement !== table.tHead))) return null;
    const cells = rowCells(head);
    if (!cells.length || cells.length > 80 || cells.some(span)) return null;
    const cols = new Map();
    for (const [index, cell] of cells.entries()) {
      // 隐藏列保留布局位置。身份字段出现时整表跳过，即使该列表头不可见。
      const raw = cell.textContent || '';
      if (raw.length > 160) return null;
      const label = key(text(cell) || '');
      const role = headers.get(label) || supplementalHeaders.get(label) ||
        (/^(?:操作|选课|课程操作|action|actions|enroll|enrollment)$/.test(label) ? 'action' : '');
      if (role !== 'teacher' && /学号|学生|名单|姓名|证件|身份证|电话|手机|邮箱|账号|密码|民族|出生|考生号|一卡通|性别|student|userid|username|passport|password|e-?mail|phone|identity|address|cookie|token|secret/i.test(key(raw))) return null;
      if (![...fields, ...counts, 'action'].includes(role)) continue;
      if (!visible(cell) || cols.has(role)) return null;
      cols.set(role, index);
    }
    if (!cols.has('section') || !cols.has('name') || (cols.has('year') && !cols.has('term')) ||
        !(cols.has('load') || cols.has('left') || (cols.has('registered') && cols.has('capacity')))) return null;
    const body = [], placeholders = [], misaligned = [];
    for (const row of shown) {
      if (row.parentElement?.tagName === 'TFOOT') continue;
      const data = rowCells(row);
      if (data.length === 1 && /^(?:暂无(?:可选课程|课程|数据|记录)|没有(?:可选课程|课程|数据|记录)|无(?:可选课程|数据|记录)|no (?:courses|results|records|data)(?: available| found)?)$/i.test(text(data[0]) || '')) {
        placeholders.push(row);
        continue;
      }
      if (data.length !== cells.length || data.some(span)) {
        misaligned.push({ row, data });
        continue;
      }
      body.push({ row, data });
    }
    return { table, cols, body, placeholders, misaligned };
  }

  function seats(shape, record) {
    const numbers = Object.create(null);
    for (const role of counts) {
      if (!shape.cols.has(role)) continue;
      const value = text(record.data[shape.cols.get(role)])?.normalize('NFKC');
      if (role === 'load') {
        const match = /^(\d{1,6})\s*\/\s*(\d{1,6})(?:\s*\/\s*([+-]?\d{1,6}))?$/.exec(value || '');
        if (!match) return null;
        for (const [index, name] of ['registered', 'capacity', 'left'].entries()) {
          const raw = match[index + 1];
          if (raw === undefined) continue;
          if (numbers[name] !== undefined && numbers[name] !== Number(raw)) return null;
          numbers[name] = Number(raw);
        }
      } else {
        const pattern = role === 'left' ? /^[+-]?\d{1,6}$/ : /^\d{1,6}$/;
        if (!pattern.test(value || '')) return null;
        numbers[role] = Number(value);
      }
    }
    const { registered, capacity, left } = numbers;
    if (registered !== undefined && capacity !== undefined) {
      const remaining = capacity - registered;
      return left === undefined || left === remaining ? { ...numbers, left: remaining } : null;
    }
    return left !== undefined && (capacity === undefined || left <= capacity) &&
      (registered === undefined || registered + left >= 0) ? numbers : null;
  }

  function buttonText(el) {
    const shown = el.tagName === 'INPUT' ? el.getAttribute('value') || '' : el.innerText || '';
    const accessible = el.getAttribute('aria-label') || '';
    return shown.trim() && accessible.trim() && key(shown) !== key(accessible) ? '' : key(shown.trim() || accessible);
  }

  function enabled(el) {
    return visible(el) && !el.matches(':disabled,[disabled]') && !el.closest('[aria-disabled=true],.disabled,.is-disabled') &&
      el.ownerDocument.defaultView.getComputedStyle(el).pointerEvents !== 'none';
  }

  const controls = 'button,input[type=button],input[type=submit],a[href],[role=button]';
  const enrollLabel = /^(?:选课|补选|选择课程|加入课程|enroll|enrol|enrollnow|register|addcourse|addclass|selectcourse)$/;
  const dropLabel = /^(?:退课|退选|取消选课|取消补选|已选|已选中|drop|dropcourse|withdraw|unenroll)$/;
  const queryLabel = /^(?:查询|查询课程|查询可选课程|搜索|搜索课程|检索|search|query|searchcourses)$/;

  function available(shape, record) {
    const at = shape.cols.get('action');
    const container = at === undefined ? record.row : record.data[at];
    const choices = all(container, controls).filter(el => visible(el) && enrollLabel.test(buttonText(el)));
    return choices.length === 1 && enabled(choices[0]) &&
      !choices[0].closest('[role=menu],[aria-haspopup]') && !/^(?:true|mixed)$/.test(choices[0].getAttribute('aria-pressed') || '');
  }

  function code(cell) {
    const value = text(cell)?.normalize('NFKC').toUpperCase();
    return sectionPattern.test(value || '') ? value : '';
  }

  function validTarget(target) {
    return target && typeof target.section === 'string' && sectionPattern.test(target.section) &&
      fields.slice(1).every(field => typeof target[field] === 'string' && target[field].length <= 550) && target.name.trim();
  }

  function matches(target, shape, record) {
    return fields.slice(1).every(field => {
      const at = shape.cols.get(field);
      if (at === undefined) return target[field] === '';
      const value = text(record.data[at]);
      return value !== null && value === target[field];
    });
  }

  function matchesOnPage(shapes, targets) {
    const wanted = new Set(targets.filter(validTarget).map(target => target.section));
    const bySection = new Map();
    for (const shape of shapes) {
      for (const record of [...shape.body, ...shape.misaligned]) {
        const section = code(record.data[shape.cols.get('section')]);
        if (!wanted.has(section) || selected(record.row) ||
            all(record.row, controls).some(el => visible(el) && dropLabel.test(buttonText(el)))) continue;
        // 即使另一条同班记录缺人数、名称不同，也不能选取其中一条。
        bySection.set(section, bySection.has(section) || shape.misaligned.length ? null : { shape, record });
      }
    }
    const hits = [];
    for (const [index, target] of targets.entries()) {
      if (!validTarget(target)) continue;
      const hit = bySection.get(target.section);
      if (!hit || !matches(target, hit.shape, hit.record)) continue;
      const numbers = seats(hit.shape, hit.record);
      if (numbers) hits.push({ row: hit.record.row, item: { index, left: numbers.left, canEnroll: available(hit.shape, hit.record) } });
    }
    return hits;
  }

  function listOnPage(docs) {
    if (!eamsPath.test(location.pathname)) return null;
    const lists = docs.flatMap(doc => all(doc, '[id=electableLessonList]'));
    return lists.length === 1 && visible(lists[0]) && eamsPath.test(lists[0].ownerDocument.location.pathname) ? lists[0] : null;
  }

  function queryButton(list) {
    const form = list.closest('form');
    if (!form) return null;
    const rawAction = form.getAttribute('action');
    if (rawAction) {
      const action = new URL(rawAction, form.ownerDocument.baseURI);
      if (action.origin !== eams || !(eamsPath.test(action.pathname) || eamsQueryPath.test(action.pathname)) || action.search || action.hash ||
          action.username || action.password) return null;
    }
    const choices = all(form, controls).filter(el => visible(el) && queryLabel.test(buttonText(el)));
    if (choices.length !== 1) return null;
    const button = choices[0];
    if (!button.matches('button[type=button],input[type=button]') || button.form !== form || !enabled(button) ||
        list.contains(button) || !['queryButton', 'lessonQueryButton'].includes(button.id) ||
        all(form.ownerDocument, '[id]').filter(el => el.id === button.id).length !== 1 ||
        button.getAttributeNames().some(name => /^(?:on|form|href|command|popover|data-(?:action|toggle|target))/.test(name))) return null;
    return button;
  }

  function querySnapshot(list, shapes) {
    if (!list) return null;
    const local = shapes.filter(({ table }) => list.tagName === 'TBODY' ?
      table === list.closest('table') : list.contains(table));
    if (local.length !== 1) return null;
    const shape = local[0];
    const body = shape.body.filter(({ row }) => list.contains(row));
    if (!body.length || shape.misaligned.length || shape.placeholders.some(row => list.contains(row))) return null;
    const rows = new Set(), groups = new Set(), numeric = new Set();
    const sections = new Set();
    const indexes = counts.filter(role => shape.cols.has(role)).map(role => shape.cols.get(role));
    const schema = JSON.stringify([...shape.cols].filter(([role]) => role !== 'action'));
    let courseDigest = 2166136261;
    const courses = [];
    for (const record of body) {
      const section = code(record.data[shape.cols.get('section')]);
      const name = text(record.data[shape.cols.get('name')]);
      if (!section || !name || !seats(shape, record) || sections.has(section)) return null;
      sections.add(section);
      rows.add(record.row);
      groups.add(record.row.parentElement);
      indexes.forEach(index => numeric.add(record.data[index]));
      courses.push(JSON.stringify([section, name]));
    }
    for (const value of courses.sort()) {
      for (let i = 0; i < value.length; i++) courseDigest = Math.imul(courseDigest ^ value.charCodeAt(i), 16777619);
    }
    return { list, table: shape.table, schema, rows, groups, numeric, courseDigest };
  }

  const sameNodes = (a, b) => a.size === b.size && [...a].every(node => b.has(node));
  const sameStructure = (a, b) => a.list === b.list && a.table === b.table &&
    sameNodes(a.groups, b.groups) && sameNodes(a.rows, b.rows) && sameNodes(a.numeric, b.numeric);

  function recordNumbers(wait, records) {
    for (const mutation of records) {
      const element = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
      const cell = element?.closest('td,th,[role=cell],[role=gridcell]');
      if (!cell || !wait.numeric.has(cell)) continue;
      const writes = mutation.type === 'characterData' ? [mutation.target] : [...mutation.addedNodes];
      const writesNumber = writes.some(node => {
        const shown = node.nodeType === 1 ? node : node.parentElement;
        return visible(shown) && /^[+-]?\d{1,6}(?:\s*\/\s*[+-]?\d{1,6}){0,2}$/
          .test(String(node.textContent || '').normalize('NFKC').trim());
      });
      if (writesNumber) {
        wait.written.add(cell);
        wait.revision++;
      }
    }
  }

  function observeNumbers(wait, form) {
    if (form === wait.form) return;
    if (wait.observer) {
      recordNumbers(wait, wait.observer.takeRecords());
      wait.observer.disconnect();
    }
    wait.form = form;
    const observer = new form.ownerDocument.defaultView.MutationObserver(records => recordNumbers(wait, records));
    observer.observe(form, { subtree: true, childList: true, characterData: true });
    wait.observer = observer;
  }

  function completeQuery(wait, current, now) {
    if (!current || current.list.ownerDocument !== wait.before.list.ownerDocument ||
        current.schema !== wait.before.schema || !current.list.closest('form')) {
      wait.next = null;
      return false;
    }
    recordNumbers(wait, wait.observer.takeRecords());
    observeNumbers(wait, current.list.closest('form'));
    wait.numeric = current.numeric;
    // 正在逐行清空或填充同一个容器时，单纯减少原容器里的行不能作为回包。
    if (current.rows.size < wait.before.rows.size && !wait.wasBusy && current.list === wait.before.list &&
        current.table === wait.before.table && sameNodes(current.groups, wait.before.groups)) {
      wait.next = null;
      return false;
    }
    const updated = !sameStructure(current, wait.before) || current.courseDigest !== wait.before.courseDigest ||
      [...current.numeric].some(cell => wait.written.has(cell));
    if (!updated) {
      wait.next = null;
      return false;
    }
    if (!wait.next || !sameStructure(wait.next.snapshot, current) ||
        wait.next.snapshot.courseDigest !== current.courseDigest || wait.next.revision !== wait.revision) {
      wait.next = { snapshot: current, revision: wait.revision, at: now };
    }
    return now - wait.next.at >= settleTime;
  }

  function endQuery(wait, failed) {
    window.clearTimeout(wait.timer);
    wait.observer.disconnect();
    document[waitKey] = { at: wait.at, failed };
  }

  // 冷却期不保留请求或筛选内容。只记住本页表单、控件身份和是否编辑过。
  const pinKey = Symbol.for('quill.watch.control');
  function unpin() {
    const held = document[pinKey];
    if (!held) return;
    held.form.removeEventListener('input', held.edit, true);
    held.form.removeEventListener('change', held.edit, true);
    delete document[pinKey];
  }
  function pin(entry, current, binding) {
    unpin();
    const held = { entry, form:entry.form, table:current.table, list:current.list, schema:current.schema,
      id:binding.id, sheet:binding.sheet, edited:false };
    held.edit = e => {
      const input = e.target;
      if (!input?.matches?.('input,textarea,select') || input.closest('dialog,[role=dialog],[aria-modal=true]')) return;
      // 验证码可能和筛选条件处于同一个表单。只凭控件类型和标签识别，不碰输入值。
      if (input.closest('thead') || !challengeField(input)) held.edited = true;
    };
    held.form.addEventListener('input', held.edit, true);
    held.form.addEventListener('change', held.edit, true);
    document[pinKey] = held;
  }
  function sameControl(held, entry, current, binding) {
    return held && !held.edited && held.entry === entry && held.form === entry.form &&
      current.table === held.table && current.list === held.list && held.schema === current.schema &&
      binding.id === held.id && binding.sheet === held.sheet;
  }

  let docs = [{ doc: document }];
  const clear = () => docs.forEach(({ doc }) => clearMark(doc));
  const stop = state => {
    clear();
    return result(state);
  };

  try {
    if (!allowed || location.protocol !== 'https:' || location.origin !== allowed ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]+$/i.test(location.hostname) ||
        /(?:^|\.)(?:localhost|local|invalid|internal|onion|test|example)$/i.test(location.hostname)) return result('unsupported');
    const scope = documents();
    docs = scope.docs;
    const mode = req?.mode;
    if (mode === 'clear') {
      const wait = document[waitKey];
      if (wait?.active) endQuery(wait, false);
      if (wait) document[waitKey] = { at:wait.at, failed:false };
      unpin();
      for (const { doc } of docs) {
        const k = Symbol.for('quill.bell.pulse'), pulse = doc[k];
        if (pulse?.observer) {
          doc.defaultView.clearTimeout(pulse.timer);
          pulse.observer.disconnect();
          delete doc[k];
        }
      }
      return stop('cleared');
    }
    const managed = req?.managed === true && !!req.binding && allowed === eams && eamsPath.test(location.pathname);
    const recovering = mode === 'retry' || mode === 'hold';
    const requesting = mode === 'refresh' || mode === 'retry';
    if ((recovering && !managed) || (requesting && allowed !== eams)) return stop('unsupported');
    if (!scope.complete || !['scan', 'locate', 'refresh', 'retry', 'hold'].includes(mode)) return stop('unsupported');
    const wait = document[waitKey];
    const now = performance.now();
    if (!recovering && (wait?.failed || (wait?.active && now - wait.at >= wait.timeout))) {
      if (wait.active) endQuery(wait, true);
      return stop('unavailable');
    }
    if (!docs[0].shown) {
      if (wait?.active) wait.next = null;
      return stop('interacting');
    }
    const shown = docs.filter(entry => entry.shown).map(entry => entry.doc);
    const states = shown.map(pageState);
    const blocked = ['login', 'closed', 'unavailable', 'limit', 'interacting', 'pending'].find(state => states.includes(state));
    if (blocked === 'limit' && managed) {
      if (wait?.active) endQuery(wait, true);
      return { ...stop('limit'), seconds:limitSeconds };
    }
    if (blocked && blocked !== 'pending' && blocked !== 'interacting') {
      if (wait?.active) endQuery(wait, true);
      return stop(blocked);
    }

    if (blocked) {
      if (wait?.active) {
        wait.next = null;
        if (blocked === 'pending' && (wait.form.closest(busy) || all(wait.form, busy).some(visible))) wait.wasBusy = true;
      }
      return stop(blocked);
    }

    const budget = { tables: 120, rows: 3000 };
    const shapes = [];
    const binding = req.binding;
    let sources = 0;
    for (const doc of shown) {
      for (const table of all(doc, tableSelector)) {
        if (--budget.tables < 0) return stop('unsupported');
        if (binding) {
          const source = table[Symbol.for('quill.watch.source')];
          if (!source || source.id !== binding.id || source.sheet !== binding.sheet ||
              source.entry !== (doc.defaultView.navigation?.currentEntry?.id ?? null)) continue;
          sources++;
          if (gridState(table) === 'inactive') {
            if (wait?.active) wait.next = null;
            return stop('inactive');
          }
        }
        const shape = tableShape(table, budget);
        if (budget.rows < 0) return stop('unsupported');
        if (shape) shapes.push(shape);
      }
    }
    if (binding && sources !== 1) {
      if (wait?.active) endQuery(wait, true);
      return stop('sourceChanged');
    }
    const list = (wait?.active || recovering || requesting) ? listOnPage(shown) : null;
    const current = querySnapshot(list, shapes);
    const held = document[pinKey];
    if (managed && held?.edited && (recovering || wait?.active)) return stop('sourceChanged');
    if (wait?.active && !recovering) {
      if (!completeQuery(wait, current, now)) return stop('pending');
      endQuery(wait, false);
    }
    const targets = Array.isArray(req.targets) ? req.targets.slice(0, 20) : [];
    if (requesting || mode === 'hold') {
      if (!list || !current) return stop('unsupported');
      // 可能同时有多张可选表，亦可能在刚才扫描后切换过筛选条件。
      const confirmed = matchesOnPage(shapes, targets);
      if (!confirmed.length || confirmed.some(hit => !current.rows.has(hit.row))) return stop('unsupported');
      const entry = queryButton(list) || (managed && headerQuery(list));
      if (!entry) return stop('unsupported');
      if (recovering && held && !sameControl(held, entry, current, binding)) return stop('sourceChanged');
      if (mode === 'hold') {
        if (!held) pin(entry, current, binding);
        if (wait?.active) endQuery(wait, true);
        return stop('held');
      }
      if (mode === 'retry' && !held) return stop('sourceChanged');
      if (wait && now - wait.at < queryInterval) return stop('pending');
      if (wait?.active) endQuery(wait, false);
      if (managed) pin(entry, current, binding);
      clear();
      // 官网页面可以每 15 秒才重绘。等待期间不显示旧位、不并发补发。
      const timeout = managed ? 45000 : queryTimeout;
      const pending = { active: true, at: now, timeout, before: current, next: null, numeric: current.numeric,
        written: new WeakSet(), revision: 0, wasBusy: false };
      observeNumbers(pending, entry.form);
      document[waitKey] = pending;
      pending.timer = window.setTimeout(() => {
        if (document[waitKey] === pending) endQuery(pending, true);
      }, timeout);
      requestList(entry);
      return result('queried');
    }
    if (!shapes.some(shape => !shape.misaligned.length)) return stop(mode === 'locate' ? 'changed' : 'unsupported');

    const hits = matchesOnPage(shapes, targets);
    if (mode === 'locate') {
      const hit = Number.isInteger(req.index) && Number.isInteger(req.left) && req.left > 0 &&
        hits.find(({ item }) => item.index === req.index && item.left === req.left && item.canEnroll);
      if (!hit) return stop('changed');
      clear();
      highlight(hit.row);
      return result('located', [hit.item]);
    }
    for (const { doc } of docs) {
      const mark = doc[markKey];
      if (mark && !hits.some(({ row, item }) => row === mark.row && item.left > 0 && item.canEnroll)) clearMark(doc);
    }
    const reply = result('ok', hits.map(({ item }) => item));
    if (Number.isInteger(req.marked) && req.marked >= 0) {
      reply.markLost = !hits.some(({ row, item }) => item.index === req.marked &&
        row.ownerDocument[markKey]?.row === row && row.hasAttribute(marker));
    }
    return reply;
  } catch {
    const wait = document[waitKey];
    if (wait?.active) endQuery(wait, true);
    return stop('unavailable');
  }
})
