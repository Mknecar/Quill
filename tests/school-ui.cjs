/* 学校、授权和跨校表格的离线测试。所有网址均被浏览器路由替换为合成页面。 */
'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  a = require('node:assert/strict');
const { chromium } = require('playwright'),
  { pathToFileURL } = require('node:url');
const ROOT = path.join(__dirname, '..');
const pagePath = path.resolve(process.argv[2] || path.join(ROOT, 'build/index.html'));
const script = fs.readFileSync(path.join(ROOT, 'build/reader.js'), 'utf8');
const A = 'https://campus-a.example.edu',
  B = 'https://grades-b.example.edu:8443',
  APP = 'https://quill-planner.invalid/index.html';
const key = 'quill.planner.public.v1';
const fixture = (head, rows) =>
  '<table><thead><tr>' +
  head.map((x) => '<th>' + x + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map((row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>').join('') +
  '</tbody></table>';
const row = (kind, items) =>
  '<div role="row">' + items.map((x) => '<span role="' + kind + '">' + x + '</span>').join('') + '</div>';
const parseOn = (pg, origin) => pg.evaluate(script.replace("/*ORIGIN*/''", "'" + origin + "'"));
const log = (message) => console.log('PASS ' + message);

(async () => {
  const exe =
    process.env.EDGE_PATH ||
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe');
  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync(exe) ? exe : undefined,
    args: [
      '--disable-background-networking',
      '--no-first-run',
      '--disable-sync',
      '--disable-extensions',
      '--disable-gpu',
      '--mute-audio',
    ],
  });
  const ctx = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    viewport: { width: 1376, height: 850 },
  });
  const pg = await ctx.newPage(),
    errors = [];
  pg.setDefaultTimeout(4400);
  pg.on('pageerror', (e) => {
    errors.push(e.message);
    console.error('page', e.message.slice(0, 150));
  });
  pg.on('console', (x) => {
    if (x.type() === 'error') errors.push(x.text().slice(0, 150));
  });
  const snap = async (name) => {
    if (process.env.QUILL_QA_SHOTS)
      await pg.screenshot({ path: path.join(process.env.QUILL_QA_SHOTS, name + '.png') });
    a.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '页面宽度 ' + name);
  };
  const act = (k) =>
    pg
      .locator('[data-act="' + k + '"]:visible')
      .first()
      .click();
  const nav = (k) => pg.locator('nav [data-tab="' + k + '"]').click();
  const input = (k) => pg.locator('dialog [name="' + k + '"]');
  const fill = (k, v) => input(k).fill(String(v)),
    select = (k, v) => input(k).selectOption(String(v));
  const read = () => pg.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const assertText = async (where, s) =>
    a.ok((await pg.locator(where).first().innerText()).includes(s), '找不到 ' + s);
  const manual = async (raw, kind = 'auto') => {
    await act('import');
    await select('kind', kind);
    await fill('paste', raw);
    await act('preview');
    await pg.locator('dialog [data-act=commit-import]').waitFor();
    await act('commit-import');
  };
  try {
    const campus = await ctx.newPage();
    let contents = '';
    await campus.route('**/*', (rt) =>
      rt.fulfill({ contentType: 'text/html; charset=utf-8', body: '<meta charset="utf-8">' + contents })
    );
    const table = fixture(
      ['Course Code', 'Course Title', 'Credits', 'Instructor', 'Platform', 'Student ID', '邮箱'],
      [['TEST01', '示例工程', '3', '甲', '主修', 'NEVER-READ', 'nobody@example.edu']]
    );
    contents = table;
    await campus.goto(A + '/catalog');
    a.deepEqual(await campus.evaluate(script), []);
    a.deepEqual(await parseOn(campus, B), []);
    const safe = await parseOn(campus, A);
    a.equal(safe[0][1][0], 'TEST01');
    a.doesNotMatch(JSON.stringify(safe), /NEVER-READ|邮箱|Student|@example/);
    contents = '<input type=password>' + table;
    await campus.goto(A + '/entry');
    a.deepEqual(await parseOn(campus, A), []);
    contents = table;
    await campus.goto(A + '/cas/login');
    a.deepEqual(await parseOn(campus, A), []);
    contents =
      '<div role="grid">' +
      row('columnheader', ['平台名称', '选课方式', '投分总数', '限报门数']) +
      row('gridcell', ['科学', '投分', '275', '3']) +
      row('gridcell', ['通识', '抽签', '', '2']) +
      '</div>';
    await campus.goto(B + '/rules');
    const ruleRows = await parseOn(campus, B);
    a.equal(ruleRows[0][2][1], '抽签');
    contents =
      '<div class="el-table"><table><tr><th>课程代码</th><th>课程名称</th><th>学分</th><th>上课教师</th></tr></table><table><tr><td>K01</td><td>示例课</td><td>2</td><td>乙</td></tr></table></div>';
    await campus.goto(B + '/classes');
    a.equal((await parseOn(campus, B))[0][1][3], '乙');
    contents =
      '<table><tr><th>课程代码</th><th>课程名称</th><th>学分</th><th>教师</th></tr><tr><td rowspan=2>K11</td><td rowspan=2>合并课</td><td rowspan=2>2</td><td>甲</td></tr><tr><td>乙</td></tr><tr style="display:none"><td>K55</td><td>隐藏行</td><td>1</td><td>丙</td></tr></table>';
    await campus.goto(A + '/mixed');
    const merged = await parseOn(campus, A);
    a.equal(merged[0].length, 3);
    a.deepEqual(merged[0][2], ['K11', '合并课', '2', '乙']);
    contents = fixture(['学号', '姓名', '电话'], [['ABC123', '测试', '123456']]);
    await campus.goto(A + '/other');
    a.deepEqual(await parseOn(campus, A), []);
    log('未授权、跨站和登录页拒读，英文表格、分离表头、合并行、角色网格和隐私列');
    await campus.close();
    await pg.goto(pathToFileURL(pagePath).href);
    await snap('welcome');
    await nav('school');
    await snap('school-before');
    await act('school-link');
    await fill('school-name', '示例大学');
    await fill('school-url', 'http://bad.example.edu');
    await act('school-save');
    await assertText('#error', 'HTTPS');
    await fill('school-url', A + '/portal');
    await act('school-save');
    if (!(await read())) throw Error('学校设置未保存 ' + (await pg.locator('dialog').innerText()));
    a.equal((await read()).profile.school.name, '示例大学');
    let opened = 0;
    pg.on('popup', () => opened++);
    await act('portal');
    await assertText('dialog', '风险告知');
    a.ok(await pg.locator('[data-act=open-external]').isDisabled());
    await act('manual-import');
    await assertText('dialog', '导入课程');
    a.equal(opened, 0);
    await act('close');
    await act('portal');
    a.equal(await input('accept-site').isChecked(), false);
    await act('close');
    log('拒绝访问后可手动导入，重试默认未勾选，未打开任何外部页面');
    await pg.locator('[data-preset=shared]').click();
    await select('rule-count', '4');
    await select('rule-scope', 'shared');
    await fill('rule-total', 350);
    for (const [i, name] of ['主修', '方向', '运动', '人文'].entries()) await fill('rule-name-' + i, name);
    await select('rule-method-2', 'lottery');
    await select('rule-method-3', 'rank');
    await pg.locator('#rule-0 summary').click();
    await fill('rule-step-0', 5);
    await fill('rule-min-0', 5);
    await fill('rule-max-0', 240);
    await fill('rule-margin-0', 3);
    await input('rule-full').check();
    await snap('rules');
    await act('rules-save');
    await assertText('#view', '350 分');
    await pg.reload();
    await nav('school');
    await assertText('#view', '示例大学');
    await snap('school');
    a.equal((await read()).profile.rules.platforms.length, 4);
    a.equal((await read()).profile.rules.total, 350);
    await act('profile');
    await select('term', '3');
    await act('save-profile');
    a.equal((await read()).profile.rules.total, 350);
    const classes =
      '课程代码,课程名称,课程序号,教师,学分,平台,参考权重,上课时间\nQA1,排版设计,QA1.01,甲,3,主修,180,周一 1-3节 1-8周\nQA2,界面设计,QA2.02,乙,2,方向,121,周二 1-2节 1-8周\nQA3,户外运动,QA3.03,丙,1,运动,,周三 1-2节 1-8周\nQA4,口述历史,QA4.05,丁,2,人文,,周五 3-4节 1-8周';
    await manual(classes);
    for (const code of ['QA1', 'QA2', 'QA3', 'QA4']) {
      await pg
        .locator('article [data-act=detail][data-code="' + code + '"]')
        .first()
        .click();
      if (code === 'QA4') {
        await pg.locator('dialog [data-act=class-edit][data-key]').first().click();
        a.equal(await input('lock').isVisible(), false);
        await fill('order', '1');
        await pg.locator('[data-choose="1"]').click();
      } else await act('pick');
    }
    await nav('bid');
    await assertText('main', '已用 350 / 350');
    await assertText('main', '等待抽签');
    await assertText('main', '第 1 志愿');
    a.equal(await pg.locator('.bid-entry').count(), 2);
    await snap('hybrid');
    const file = pg.waitForEvent('download');
    await act('bid-csv');
    const exportText = fs.readFileSync(await (await file).path(), 'utf8');
    a.match(exportText, /QA3.*运动,,,,?无需投分/);
    a.match(exportText, /分配参考,高出参考分数,需核对事项,暂留预算/);
    a.match(exportText, /QA4.*志愿排序,1/);
    log('学校入口、混合机制、350 分共用预算、志愿排序、步长上限、导出与刷新');
    await act('import');
    await select('kind', 'plan');
    await fill('paste', '内部识别码,内部标题,课程学分,身份证号\nQA5,示例选修,3,EXCLUDE-ME');
    await act('map-columns');
    await pg.locator('.map-col[data-index="0"]').selectOption('code');
    await pg.locator('.map-col[data-index="1"]').selectOption('name');
    a.equal(await pg.locator('.map-col[data-index="3"]').count(), 0);
    await input('remember-cols').check();
    await snap('mapping');
    await act('preview');
    await act('commit-import');
    let saved = await read();
    a.equal(saved.layouts.length, 1);
    a.doesNotMatch(JSON.stringify(saved), /EXCLUDE-ME|内部识别码/);
    await act('import');
    await select('kind', 'plan');
    await fill('paste', '内部识别码,内部标题,课程学分,身份证号\nQA6,示例选修二,2,EXCLUDE-ME');
    await act('preview');
    await pg.locator('[data-act=commit-import]').waitFor();
    await assertText('#preview', '保存的列对应');
    await act('commit-import');
    a.equal((await read()).courses.length, 6);
    await nav('data');
    await act('forget-columns');
    await act('confirm');
    a.equal((await read()).layouts.length, 0);
    log('选择列、记住对应关系、排除身份字段和清除偏好');
    await nav('school');
    await act('rules-import');
    await fill('paste', '平台名称,选课方式,总分,可用分数\n核心,投分,200,100');
    await act('preview');
    await pg.locator('#error:visible').waitFor();
    await assertText('#error', '投分总数');
    a.equal(await pg.locator('[data-act=commit-import]').count(), 0);
    await pg.locator('.map-col[data-index="2"]').selectOption('');
    await act('preview');
    await pg.locator('[data-act=commit-import]').waitFor();
    await assertText('#preview', '100 分');
    await act('back-preview');
    a.equal(await pg.locator('[data-act=commit-import]').count(), 0);
    await fill('paste', ruleRows[0].map((r) => r.join('\t')).join('\n'));
    await act('preview');
    await pg.locator('[data-act=commit-import]').waitFor();
    await assertText('#preview', '275 分');
    a.equal((await read()).profile.rules.platforms.length, 4);
    await act('commit-import');
    a.equal((await read()).profile.rules.platforms.length, 2);
    await act('undo');
    a.equal((await read()).profile.rules.platforms.length, 4);
    log('规则预览、确认导入与撤销');
    for (const width of [1366, 1024, 768, 390, 360]) {
      await pg.setViewportSize({ width, height: 820 });
      await nav('school');
      await snap('school-' + width);
      await act('rules-editor');
      await snap('editor-' + width);
      a.ok(
        await pg.locator('.modal-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
        '弹窗超出 ' + width
      );
      await act('close');
    }
    log('学校规则和编辑弹窗 5 种宽度无横向溢出');
    await pg.setViewportSize({ width: 1376, height: 850 });
    const fake = await ctx.newPage();
    fake.setDefaultTimeout(4500);
    await fake.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(pagePath) })
    );
    await fake.addInitScript(() => {
      window.sent = [];
      const channel = new EventTarget();
      channel.postMessage = (x) => window.sent.push(x);
      if (!window.chrome) window.chrome = {};
      window.chrome.webview = channel;
    });
    await fake.goto(APP);
    const post = (data) =>
      fake.evaluate(
        (d) => window.chrome.webview.dispatchEvent(new MessageEvent('message', { data: d })),
        data
      );
    await post({ type: 'tables', origin: A, tables: safe });
    a.equal(await fake.locator('dialog[open]').count(), 0);
    await fake.locator('#top [data-act=portal]').click();
    await fake.locator('[name=school-url]').fill(A + '/catalog');
    await fake.locator('[data-act=school-request]').click();
    a.equal(await fake.evaluate(() => window.sent[0]), 'request-school:' + A + '/catalog');
    await post({ type: 'school-session', origin: A });
    await post({ type: 'tables', origin: B, tables: safe });
    a.equal(await fake.locator('dialog[open]').count(), 0);
    await post({ type: 'tables', origin: A, tables: safe });
    await fake.locator('[data-act=commit-import]').waitFor();
    a.equal(await fake.evaluate((k) => localStorage.getItem(k), key), null);
    await fake.locator('[data-act=commit-import]').click();
    await fake.locator('[data-act=revoke]').click();
    a.equal(await fake.evaluate(() => window.sent.at(-1)), 'revoke-school');
    await post({ type: 'tables', origin: A, tables: safe });
    a.equal(await fake.locator('dialog[open]').count(), 0);
    const update = (status, version = '') => post({ type: 'quill-update', status, version });
    await post({ type: 'quill-locations', program: 'Q:/demo/app', data: 'Q:/demo/<i>test</i>' });
    await fake.locator('nav [data-tab=data]').click();
    a.match(await fake.locator('#local-paths').innerText(), /Q:\/demo/);
    a.equal(await fake.locator('#local-paths i').count(), 0);
    await update('ready');
    a.equal(await fake.evaluate(() => window.sent.at(-1)), 'quill-check');
    await update('available', '1.10.0');
    await fake.locator('#version-banner [data-act=quill-download]').click();
    a.equal(await fake.evaluate(() => window.sent.at(-1)), 'quill-download');
    await update('failed', '1.10.0');
    a.match(await fake.locator('#version-banner').innerText(), /失败/);
    await fake.locator('[data-act=quill-hide]').click();
    await fake.locator('nav [data-tab=help]').click();
    await fake.locator('[data-act=quill-toggle]').click();
    await fake.reload();
    await update('ready');
    a.deepEqual(await fake.evaluate(() => window.sent), []);
    await fake.locator('nav [data-tab=help]').click();
    await fake.locator('[data-act=quill-check]').click();
    a.deepEqual(await fake.evaluate(() => window.sent), ['quill-check']);
    await update('current');
    a.match(await fake.locator('#version-controls').innerText(), /已是最新/);
    await fake.locator('[data-act=quill-toggle]').click();
    await fake.reload();
    await update('ready');
    a.deepEqual(await fake.evaluate(() => window.sent), []);
    log('启动检查、新版提示、用户确认、失败与重试、开关持久化和一天内去重');
    await fake.locator('nav [data-tab=help]').click();
    await fake.locator('[data-act=quill-close-mode]').click();
    a.equal(await fake.evaluate(() => window.sent.at(-1)), 'quill-close-mode');
    await post({type:'quill-close-mode', mode:'tray'});
    a.match(await fake.locator('#version-controls').innerText(), /收起到托盘/);
    await post({type:'quill-close-mode', mode:'exit'});
    a.match(await fake.locator('#version-controls').innerText(), /主窗口 × · 完全退出/);
    log('关闭方式设置、托盘驻留与完全退出显示');
    await fake.close();
    log('模拟桌面消息通道拒绝无会话、错误来源及撤销后的表格，确认前无落盘');
    a.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err.message.slice(0, 400), err.stack.split('\n').slice(-3));
  process.exitCode = 1;
});
