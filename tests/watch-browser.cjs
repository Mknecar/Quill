/* Windows 教务 DOM 离线回归。所有文档均由 Playwright 路由从虚构样例返回。 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { header } = require('../web/import');

const raw = fs.readFileSync(path.join(__dirname, '../native/watch.js'), 'utf8');
assert.match(raw, /\/\*ORIGIN\*\/\s*''/);
assert.match(raw, /\/\*HEADERS\*\/\s*\[\]/);
assert.match(raw.trim(), /\}\)$/);
const script = raw.replace(/\/\*HEADERS\*\/\s*\[\]/, () => JSON.stringify([...header]));
const campus = 'https://courses.example.edu';
const other = 'https://another.example.edu';
const eams = 'https://eams.uestc.edu.cn';
const eamsPage = eams + '/eams/stdElectCourse!defaultPage.action';
const label = '虚构光学';
const target = (section = 'QX01.01', name = label, fields = {}) => ({
  section, name, teacher: '', time: '', campus: '', term: '', year: '', code: '', ...fields,
});
const item = (index, left, canEnroll = true) => ({ index, left, canEnroll });
const answer = (state, items = []) => ({ state, items });
const cols = ['教学班号', '课程名', '余量', '操作'];
const enroll = '<button type="button" onclick="window.enrollClicks++">选课</button>';
const attrs = 'data-quill-watch-highlight';
const row = (values, tag = 'td') => '<tr>' + values.map(v => '<' + tag + '>' + v + '</' + tag + '>').join('') + '</tr>';
const table = (rows, headings = cols, attr = '') =>
  '<table ' + attr + '><thead>' + row(headings, 'th') + '</thead><tbody>' + rows.map(values => row(values)).join('') + '</tbody></table>';
const fixtures = body => '<!DOCTYPE html><meta charset=utf-8><title>离线课程样例</title>' + body;
const query = '<button type="button" id="queryButton">查询</button>';
const course = (section = 'QX01.01', name = label, left = '3', action = enroll) => [section, name, left, action];
const check = (html, button = query, duplicate = '', listId = 'electableLessonList') =>
  '<form action="/eams/stdElectCourse!query.action">' + button + '<div id="' + listId + '">' + html +
  '</div></form>' + duplicate;

let browser;
before(async () => {
  const exe = process.env.EDGE_PATH || path.join(process.env['ProgramFiles(x86)'] || '',
    'Microsoft/Edge/Application/msedge.exe');
  browser = await chromium.launch({
    headless: true, executablePath: fs.existsSync(exe) ? exe : undefined,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-extensions',
      '--disable-sync', '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
});

after(async () => {
  if (browser) await browser.close();
});

async function pageFor(t, entries) {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block', viewport: { width: 950, height: 620 } });
  t.after(() => context.close());
  const errors = [], blocked = [];
  await context.routeWebSocket('**/*', ws => ws.close());
  await context.route('**/*', route => {
    const req = route.request();
    if (req.method() === 'GET' && req.resourceType() === 'document' && entries.has(req.url())) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixtures(entries.get(req.url())) });
    }
    blocked.push(req.url());
    return route.abort('blockedbyclient');
  });
  await context.addInitScript(() => {
    window.enrollClicks = 0;
    window.queryClicks = 0;
    window.formSubmits = 0;
    document.addEventListener('submit', event => {
      event.preventDefault();
      window.formSubmits++;
    });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(entries.keys().next().value);
  const run = (mode, targets = [target()], params = {}, origin = new URL(page.url()).origin) => {
    const js = script.replace(/\/\*ORIGIN\*\/\s*''/, () => JSON.stringify(origin));
    return page.evaluate(js + '(' + JSON.stringify({ mode, targets, ...params }) + ')');
  };
  return { page, run, errors, blocked };
}

test('精确映射中英文表头，按目标顺序返回至多 20 项；输出只有状态、下标、余量和按钮状态', async t => {
  const english = ['Course Code', 'Section ID', 'Course Title', 'Instructor', 'Meeting Time', 'Campus',
    'Academic Year', 'Semester', 'Enrolled/Capacity/Remaining', 'Actions'];
  const detail = { code: 'QX02', teacher: '示例讲师', time: 'Monday 9:00', campus: 'North', year: '2090–2091', term: 'Autumn' };
  const englishRow = [detail.code, 'qx02.02', 'Example Course', detail.teacher, detail.time, detail.campus,
    detail.year, detail.term, '10/12/2', '<a href="#enroll">Enroll</a>'];
  const many = Array.from({ length: 21 }, (_, index) => course('MO' + index, '课堂 ' + index));
  const html = table([course(), course('QX05.01', '过额课程', '-1', '<button disabled>选课</button>'),
    course('QX06.01', '已满课程', '0', '<span>选课</span>'), ...many]) + table([englishRow], english);
  const { run, page, errors, blocked } = await pageFor(t, new Map([[campus + '/list', html]]));
  assert.deepEqual(await run('scan', [target('QX02.02', 'Example Course', detail), target('MISSING', '缺席'),
    target(), target('QX05.01', '过额课程'), target('QX06.01', '已满课程')]),
    answer('ok', [item(0, 2), item(2, 3), item(3, -1, false), item(4, 0, false)]));
  const same = target('QX02.02', 'Example Course', detail);
  for (const field of ['name', 'code', 'teacher', 'time', 'campus', 'year', 'term']) {
    assert.deepEqual(await run('scan', [{ ...same, [field]: '不同' }]), answer('ok'), field);
  }
  assert.deepEqual(await run('scan', [{ ...same, teacher: '' }, target('qx01.01')]), answer('ok'));
  assert.deepEqual(await run('scan', many.map(values => target(values[0], values[1]))),
    answer('ok', many.slice(0, 20).map((_, i) => item(i, 3))));
  assert.deepEqual(await run('scan', [target()], {}, other), answer('unsupported'));
  assert.deepEqual(await run('refresh'), answer('unsupported'));
  assert.equal(await page.evaluate(() => window.enrollClicks + window.formSubmits), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
});

test('隐藏、已选、身份、跨域框架和重复班次不进入结果；同源可见框架可定位', async t => {
  const url = campus + '/list';
  const nested = campus + '/embedded';
  const hidden = campus + '/hidden';
  const foreign = other + '/foreign';
  const body = table([course('DU.01', '重复', '9'), course('DU.01', '重复', '9'),
    course('CF.01', '冲突', '9'), course('CF.01', '冲突', '')]) +
    '<div id=electedLessonList>' + table([course()]) + '</div>' +
    '<div hidden>' + table([course()]) + '</div>' +
    table([course().concat('虚构身份')], cols.concat('学号')) +
    '<iframe src="' + nested + '"></iframe><iframe style="opacity:0" src="' + hidden + '"></iframe>' +
    '<iframe src="' + foreign + '"></iframe>';
  const { page, run } = await pageFor(t, new Map([[url, body], [nested, table([course()])],
    [hidden, table([course()])], [foreign, table([course()])]]));
  const targets = [target('DU.01', '重复'), target(), target('CF.01', '冲突')];
  assert.deepEqual(await run('scan', targets), answer('ok', [item(1, 3)]));
  assert.deepEqual(await run('locate', targets, { index: 0, left: 9 }), answer('changed'));
  assert.deepEqual(await run('locate', targets, { index: 1, left: 3 }), answer('located', [item(1, 3)]));
  const frame = page.frames().find(candidate => candidate.url() === nested);
  const marked = frame.locator('tr[' + attrs + ']');
  assert.equal(await marked.count(), 1);
  assert.equal(await marked.locator('td').first().evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
  await page.locator('iframe').first().evaluate(el => { el.hidden = true; });
  assert.deepEqual(await run('scan', targets), answer('ok'));
  assert.equal(await marked.count(), 0);
  assert.deepEqual(await run('locate', targets, { index: 1, left: 3 }), answer('changed'));
});

test('绑定首次读表的实际节点和文档，内嵌页或同号班换表后失效', async t => {
  const pageA = campus+'/frame-a',pageB = campus+'/frame-b';
  const html = table([course()])+table([course(undefined,undefined,'9')])+'<iframe src="'+pageA+'"></iframe>';
  const {page,run} = await pageFor(t,new Map([[campus+'/main',html],[pageA,table([course()])],
    [pageB,table([course(undefined,undefined,'8')])]]));
  const key='a'.repeat(32);
  const reader = fs.readFileSync(path.join(__dirname,'../native/read.js'),'utf8')
    .replace(/\/\*ORIGIN\*\/\s*''/,()=>JSON.stringify(campus))
    .replace(/\/\*BATCH\*\/\s*''/,()=>JSON.stringify(key))
    .replace(/\/\*HEADERS\*\/\s*\[\]/,()=>JSON.stringify([...header]));
  const read = async()=>assert.equal((await page.evaluate(reader)).length,3);
  const bound = (sheet,id=key)=>run('scan',[target()],{binding:{id,sheet}});
  await read();
  assert.deepEqual(await bound(0),answer('ok',[item(0,3)]));
  assert.deepEqual(await bound(1),answer('ok',[item(0,9)]));
  assert.deepEqual(await bound(2),answer('ok',[item(0,3)]));
  assert.deepEqual(await bound(1,'x'),answer('sourceChanged'));
  await page.frames().find(f=>f.url()===pageA).evaluate(()=>history.pushState(null,'','/newview'));
  assert.deepEqual(await bound(2),answer('sourceChanged'));
  await read();
  await page.frames().find(f=>f.url().endsWith('/newview')).goto(pageB);
  assert.deepEqual(await bound(2),answer('sourceChanged'));
  await page.locator('table').first().evaluate(node=>node.remove());
  assert.deepEqual(await bound(0),answer('sourceChanged'));
  assert.deepEqual(await bound(1),answer('ok',[item(0,9)]));
});

test('空白可选列允许精确匹配，教师栏一旦变更必须重新核对', async t => {
  const html=table([[...course(),'']], [...cols,'教师']);
  const {page,run} = await pageFor(t,new Map([[campus+'/blank',html]]));
  assert.deepEqual(await run('scan'),answer('ok',[item(0,3)]));
  await page.locator('td').last().evaluate(cell=>{cell.textContent='新教师';});
  assert.deepEqual(await run('scan'),answer('ok'));
});

test('人数拒绝空缺、小数、占位及不一致；错位表和重复表不能产生可定位班次', async t => {
  const cases = [
    ['EMPTY.01', '空', '', '0', '40', ''],
    ['DOT.01', '小数', '1.5', '39', '40', '39/40/1'],
    ['DASH.01', '占位', '-', '39', '40', '39/40/1'],
    ['BAD.01', '矛盾', '2', '39', '40', '39/40/1'],
    ['CAP.01', '容量矛盾', '1', '39', '99', '39/40/1'],
    ['POS.01', '有效', '1', '39', '40', '39/40/1'],
    ['ZERO.01', '零值', '0', '0', '0', '0/0/0'],
    ['COPY.01', '完全重复', '2', '38', '40', '38/40/2'],
  ];
  const numbers = ['教学班号', '课程名称', '剩余人数', '已选人数', '上限人数', '已选/上限/剩余', '操作'];
  const html = table(cases.map(values => [...values, enroll]), numbers) +
    table([course('COPY.01', '完全重复', '2')]) +
    table([course('BROKEN.01', '错位重复', '5')]) +
    table([['BROKEN.01', '错位重复', '5']]) +
    table([['SHIFT.01', '错位', '2', '<td>错列</td>', enroll]]) +
    table([course('BADHEAD.01', '重复表头')], ['教学班号', '教学班', '余量', '操作']) +
    table([course('HIDDEN.01', '不可见表头')], ['<span hidden>教学班号</span>', '课程名', '余量', '操作']) +
    '<div role=grid><div role=row><span role=columnheader>CRN</span><span role=columnheader>Course Name</span>' +
    '<span role=columnheader>Seats Remaining</span></div><div role=row><span role=gridcell>GRID.01</span>' +
    '<span role=gridcell>Grid Course</span><span role=gridcell>5</span></div></div>';
  const { run } = await pageFor(t, new Map([[campus + '/list', html]]));
  const targets = [...cases.map(values => target(values[0], values[1])), target('SHIFT.01', '错位'),
    target('BADHEAD.01', '重复表头'), target('HIDDEN.01', '不可见表头'), target('GRID.01', 'Grid Course'), target('BROKEN.01', '错位重复')];
  assert.deepEqual(await run('scan', targets), answer('ok', [item(5, 1), item(6, 0), item(11, 5, false)]));
  assert.deepEqual(await run('locate', targets, { index: 7, left: 2 }), answer('changed'));
});

test('定位复核当前余量和按钮，滚动居中，异常扫描清掉自己的标记', async t => {
  const html = '<div style="height:1230px"></div>' + table([course()]) + '<div style="height:1100px"></div>' +
    '<div data-quill-watch-highlight id=site-mark></div>';
  const { page, run } = await pageFor(t, new Map([[campus + '/list', html]]));
  assert.deepEqual(await run('locate', [target()], { index: 0, left: 2 }), answer('changed'));
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.deepEqual(await run('locate', [target()], { index: 0, left: 3 }), answer('located', [item(0, 3)]));
  const bounds = await page.locator('tbody tr').boundingBox();
  assert.ok(Math.abs((bounds.y + bounds.height / 2) - 310) < 2);
  assert.deepEqual(await run('scan'), answer('ok', [item(0, 3)]));
  assert.equal(await page.locator('tbody tr[' + attrs + ']').count(), 1);
  await page.locator('tbody button').evaluate(el => { el.disabled = true; });
  assert.equal(await page.locator('tbody tr[' + attrs + ']').count(), 0);
  assert.deepEqual(await run('scan'), answer('ok', [item(0, 3, false)]));
  assert.deepEqual(await run('locate', [target()], { index: 0, left: 3 }), answer('changed'));
  await page.locator('tbody button').evaluate(el => { el.disabled = false; });
  assert.deepEqual(await run('locate', [target()], { index: 0, left: 3 }), answer('located', [item(0, 3)]));
  assert.deepEqual(await run('clear'), answer('cleared'));
  assert.equal(await page.locator('tbody tr[' + attrs + ']').count(), 0);
  assert.equal(await page.locator('#site-mark[' + attrs + ']').count(), 1);
  assert.equal(await page.evaluate(() => window.enrollClicks + window.formSubmits), 0);
});

test('登录、验证码、输入、弹框、加载、关轮、限流、错误页都阻止定位与刷新', async t => {
  const html = check('<div style="height:1230px"></div>' + table([course()])) + '<div id=condition></div>';
  const { page, run, blocked } = await pageFor(t, new Map([[eamsPage, html], [eams + '/eams/login.action', html]]));
  await page.evaluate(() => document.querySelector('#queryButton').addEventListener('click', () => window.queryClicks++));
  const cases = [
    ['login', '<input type=password>'], ['interacting', '<input name=verifyCode>'],
    ['interacting', '<input id=validateCode>'], ['interacting', '<input placeholder="请输入验证码">'],
    ['interacting', '<input aria-label="验证码">'], ['interacting', '<input id=verifyCode>'],
    ['interacting', '<dialog open>提示</dialog>'], ['interacting', '<input id=filter>', true],
    ['interacting', '<div role=combobox aria-expanded=true>筛选</div>'],
    ['pending', '<div aria-busy=true>loading</div>'], ['closed', '<div role=status>选课轮次已结束</div>'],
    ['limit', '<h1>429 Too Many Requests</h1>'], ['unavailable', '<div role=alert>查询失败</div>'],
  ];
  for (const [state, markup, focus] of cases) {
    await page.evaluate(({ markup, focus }) => {
      const condition = document.querySelector('#condition');
      condition.innerHTML = markup;
      if (focus) condition.querySelector('input').focus({ preventScroll: true });
    }, { markup, focus });
    assert.deepEqual(await run('locate', [target()], { index: 0, left: 3 }), answer(state), markup);
    assert.deepEqual(await run('refresh'), answer(state), markup);
    assert.equal(await page.evaluate(() => scrollY + window.queryClicks), 0);
  }
  await page.goto(eams + '/eams/login.action');
  assert.deepEqual(await run('scan'), answer('login'));
  await assert.rejects(page.evaluate(() => fetch('https://outside.example.edu/no-network')));
  assert.deepEqual(blocked, ['https://outside.example.edu/no-network']);
});

test('刷新仅作用于 EAMS 本科选课页同表单唯一安全查询按钮', async t => {
  const html = table([course()]);
  const categories = new Map([
    [eamsPage + '?fixture=submit', check(html, '<button id=queryButton type=submit>查询</button>')],
    [eamsPage + '?fixture=implicit', check(html, '<button id=queryButton>查询</button>')],
    [eamsPage + '?fixture=unsafe', check(html, '<button id=queryButton type=button onclick="this.form.submit()">查询</button>')],
    [eamsPage + '?fixture=duplicate', check(html, query + '<button type=button>搜索课程</button>')],
    [eamsPage + '?fixture=duplicate-id', check(html, query, '<div hidden id=electableLessonList></div>')],
    [eamsPage + '?fixture=disabled', check(html, '<button id=queryButton type=button disabled>查询</button>')],
    [eamsPage + '?fixture=wrong-label', check(html, '<button id=queryButton type=button>退课</button>')],
    [eamsPage + '?fixture=unknown', check(html, '<button id=otherButton type=button>查询</button>')],
    [eamsPage + '?fixture=wrong-form', check(html, '') + '<form>' + query + '</form>'],
    [eamsPage + '?fixture=foreign-form', check(html).replace('/eams/stdElectCourse!query.action', other + '/query')],
    [eams + '/eams/wrong.action', check(html)],
    [eams + '/eams/lessonSelect!defaultPage.action', check(html)],
    [eams + '/eams/stdElectCourse!query.action', check(html)],
    [eams + '/eams/stdElect!elect.action', check(html)],
    [eams + '/eams/electCourse.action/extra', check(html)],
    [campus + '/eams/stdElectCourse!defaultPage.action', check(html)],
  ]);
  const rejected = [...categories.keys(), eams + '/eams/outer.action'];
  categories.set(rejected.at(-1), '<iframe src="' + eamsPage + '?fixture=frame"></iframe>');
  categories.set(eamsPage + '?fixture=frame', check(html));
  const { page, run, blocked } = await pageFor(t, categories);
  for (const url of rejected) {
    await page.goto(url);
    await page.evaluate(() => document.addEventListener('click', () => window.queryClicks++));
    assert.deepEqual(await run('refresh'), answer('unsupported'), url);
    assert.equal(await page.evaluate(() => window.queryClicks + window.formSubmits + window.enrollClicks), 0, url);
  }
  assert.deepEqual(blocked, []);
});

test('查询前再次确认目标仍在这一张可选表，不能刷新别的表格', async t => {
  const wrong = check(table([course('OUT.01','另一门课')])) + table([course()]);
  const {page,run} = await pageFor(t, new Map([[eamsPage, wrong]]));
  await page.evaluate(()=>document.querySelector('#queryButton').addEventListener('click',()=>window.queryClicks++));
  assert.deepEqual(await run('scan'), answer('ok', [item(0, 3)]));
  assert.deepEqual(await run('refresh'), answer('unsupported'));
  await page.locator('table').first().locator('tbody tr td').first().evaluate(el => {el.textContent='QX01.01';});
  assert.deepEqual(await run('refresh'), answer('unsupported'));
  assert.equal(await page.evaluate(()=>window.queryClicks+window.formSubmits+window.enrollClicks),0);
});

test('刷新允许已有余量；旧表、行重排、过渡行和忙态保持等待；实际更新后才恢复扫描', async t => {
  const first = course();
  const second = course('QX02.01', '虚构课程乙', '0');
  const { page, run, blocked, errors } = await pageFor(t, new Map([[eamsPage, check(table([first, second]))]]));
  await page.clock.install();
  await page.evaluate(() => document.querySelector('#queryButton').addEventListener('click', () => window.queryClicks++));
  await page.evaluate(() => { window.savedRows = [...document.querySelectorAll('tbody tr')]; });
  const clock = ms => page.clock.runFor(ms);
  assert.deepEqual(await run('scan'), answer('ok', [item(0, 3)]));
  assert.deepEqual(await run('refresh'), answer('queried'));
  assert.deepEqual(await run('scan'), answer('pending'));
  assert.deepEqual(await run('refresh'), answer('pending'));
  await page.locator('tbody').evaluate(el => el.append(el.firstElementChild));
  await clock(700);
  assert.deepEqual(await run('scan'), answer('pending'), '同一批 DOM 行重排');
  await page.locator('tbody').evaluate(el => { el.innerHTML = '<tr><td colspan=4>暂无数据</td></tr>'; });
  await clock(750);
  assert.deepEqual(await run('scan'), answer('pending'), '短暂无数据不能算更新');
  await page.locator('tbody').evaluate(el => el.replaceChildren(window.savedRows[0].cloneNode(true)));
  assert.deepEqual(await run('scan'), answer('pending'), '只有暂时渲染的一部分数据');
  await clock(650);
  assert.deepEqual(await run('scan'), answer('pending'), '同容器里尚未渲染完的部分行不能算更新');
  await page.locator('tbody').evaluate(el => el.replaceChildren(...window.savedRows));
  assert.deepEqual(await run('scan'), answer('pending'), '恢复原有 DOM 行');
  await page.locator('tbody tr').first().locator('td').nth(2).evaluate(el => { el.textContent = '4'; });
  await page.locator('table').evaluate(el => { el.setAttribute('aria-busy', 'true'); });
  await clock(700);
  assert.deepEqual(await run('scan'), answer('pending'));
  await page.locator('table').evaluate(el => { el.removeAttribute('aria-busy'); });
  assert.deepEqual(await run('scan'), answer('pending'));
  await clock(550);
  assert.deepEqual(await run('scan'), answer('ok', [item(0, 4)]));
  assert.deepEqual(await run('refresh'), answer('pending'), '查询间隔仍不足 5 秒');
  await clock(5000);
  assert.deepEqual(await run('refresh'), answer('queried'));
  assert.equal(await page.evaluate(() => window.queryClicks), 2);
  await clock(12100);
  assert.deepEqual(await run('scan'), answer('unavailable'));
  assert.deepEqual(await run('refresh'), answer('unavailable'));
  assert.equal(await page.evaluate(() => window.queryClicks), 2);
  assert.equal(await page.evaluate(() => window.formSubmits + window.enrollClicks), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
});

test('同余量回包可由 tbody、行替换和人数同值重写确认，表头和备注变化不确认', async t => {
  const html = table([[...course(), '旧备注'], [...course('QX02.01', '虚构课程乙', '7'), '其他']],
    [...cols, '备注']).replace('<tbody>', '<tbody id=electableLessonList>');
  const routes = ['/eams/stdElectCourse.action', '/eams/stdElect!defaultPage.action',
    '/eams/electCourse!index.action', '/eams/stdElectCourse!index.action'];
  const form = '<form>' + query + html + '</form>';
  const { page, run, blocked, errors } = await pageFor(t, new Map(routes.map(route => [eams + route, form])));
  await page.clock.install();
  const applyReply = [
    () => page.locator('tbody').evaluate(el => el.replaceWith(el.cloneNode(true))),
    () => page.locator('tbody tr').first().evaluate(el => el.replaceWith(el.cloneNode(true))),
    () => page.locator('tbody tr').first().locator('td').nth(2).evaluate(el => { el.textContent = el.innerText; }),
    () => page.locator('tbody tr').first().locator('td').nth(2).evaluate(el => {
      el.firstChild.nodeValue = el.firstChild.nodeValue;
    }),
  ];
  for (const [index, route] of routes.entries()) {
    await page.goto(eams + route);
    await page.evaluate(() => document.querySelector('#queryButton').addEventListener('click', () => window.queryClicks++));
    assert.deepEqual(await run('scan'), answer('ok', [item(0, 3)]), route);
    assert.deepEqual(await run('refresh'), answer('queried'), route);
    await page.locator('thead').evaluate(el => el.replaceWith(el.cloneNode(true)));
    await page.locator('thead th').last().evaluate(el => { el.textContent = '说明'; });
    await page.locator('tbody tr').first().locator('td').nth(2).evaluate(el => {
      const badge = document.createElement('span');
      badge.hidden = true;
      badge.textContent = '12';
      el.append(badge);
    });
    await page.locator('tbody tr').first().locator('td').last().evaluate(el => {
      const next = el.cloneNode();
      next.textContent = '更新后的无关备注';
      el.replaceWith(next);
    });
    assert.deepEqual(await run('scan'), answer('pending'), route);
    await page.clock.runFor(550);
    assert.deepEqual(await run('scan'), answer('pending'), route);
    await applyReply[index]();
    assert.deepEqual(await run('scan'), answer('pending'), route);
    await page.clock.runFor(550);
    assert.deepEqual(await run('scan'), answer('ok', [item(0, 3)]), route);
    assert.equal(await page.evaluate(() => window.queryClicks), 1);
    assert.equal(await page.evaluate(() => window.formSubmits + window.enrollClicks), 0);
  }
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
});
