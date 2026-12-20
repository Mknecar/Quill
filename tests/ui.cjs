/* 可选集成测试。只使用本地文件和虚构数据，校内表格路由在网络发出前由本地固定页面接管。 */
'use strict';
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  path = require('node:path');
const { pathToFileURL } = require('node:url'),
  a = require('node:assert/strict'),
  z = require('node:zlib');
const root = path.resolve(__dirname, '..');
const target = pathToFileURL(path.resolve(process.argv[2] || path.join(root, 'build/index.html'))).href;
const KEY = 'quill.planner.public.v1',
  errors = [];
const readFile = (name) => fs.readFileSync(path.join(root, name), 'utf8');
// 小型双工作表样本，覆盖普通文本、共享字符串与缓存数值。
function workbook() {
  const files = {
    'xl/workbook.xml':
      '<workbook xmlns:r="urn:id"><sheets><sheet name="空表" r:id="S1"/><sheet name="计划" r:id="S2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="S1" Target="worksheets/sheet1.xml"/><Relationship Id="S2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml':
      '<sst><si><t>课程代码</t></si><si><t>课程名称</t></si><si><t>学分</t></si><si><t>建议学期</t></si><si><t>课程性质</t></si><si><t>模块</t></si><si><t>姓名</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':
      '<worksheet><sheetData><row>' +
      Array.from('ABCDEFG', (k, i) => '<c r="' + k + '1" t="s"><v>' + i + '</v></c>').join('') +
      '</row><row>' +
      ['UIT01', '示例材料', '3', '4', '必修', '方向', '忽略身份字段']
        .map(
          (v, i) => '<c r="' + String.fromCharCode(65 + i) + '2" t="inlineStr"><is><t>' + v + '</t></is></c>'
        )
        .join('') +
      '</row></sheetData></worksheet>',
  };
  const entries = [],
    centers = [];
  let size = 0;
  for (const [name, txt] of Object.entries(files)) {
    const n = Buffer.from(name),
      data = Buffer.from(txt),
      comp = z.deflateRawSync(data),
      header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(z.crc32(data), 14);
    header.writeUInt32LE(comp.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(n.length, 26);
    const center = Buffer.alloc(46);
    center.writeUInt32LE(0x02014b50);
    center.writeUInt16LE(20, 4);
    header.copy(center, 6, 4, 30);
    center.writeUInt32LE(size, 42);
    centers.push(center, n);
    entries.push(header, n, comp);
    size += 30 + n.length + comp.length;
  }
  const dir = Buffer.concat(centers),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(5, 8);
  end.writeUInt16LE(5, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(size, 16);
  return Buffer.concat([...entries, dir, end]);
}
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
      '--disable-extensions',
      '--disable-sync',
      '--disable-gpu',
      '--mute-audio',
    ],
  });
  const ctx = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    viewport: { width: 1340, height: 815 },
  });
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(4500);
  const act = (k) =>
      pg
        .locator('[data-act="' + k + '"]:visible')
        .first()
        .click(),
    click = (x) => pg.locator(x).first().click();
  const nav = (k) => click('nav [data-tab="' + k + '"]');
  const fill = (k, s) => pg.locator('dialog [name="' + k + '"]').fill(String(s)),
    select = (k, s) => pg.locator('dialog [name="' + k + '"]').selectOption(String(s));
  const read = () => pg.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
  const includes = async (selector, s) =>
    a.ok((await pg.locator(selector).innerText()).includes(s), '页面应包含 ' + s);
  const download = async (k) => {
    const wait = pg.waitForEvent('download');
    await act(k);
    return fs.readFileSync(await (await wait).path(), 'utf8');
  };
  const paste = async (raw, kind = 'auto') => {
    await act('import');
    await select('kind', kind);
    await fill('paste', raw);
    await act('preview');
    if (!(await pg.locator('[data-act="commit-import"]').count()))
      throw Error('预览未生成 ' + (await pg.locator('dialog').innerText()).slice(0, 350));
    await act('commit-import');
  };
  const isClean = async () =>
    a.equal(
      await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
      '整页出现横向溢出'
    );
  pg.on('pageerror', (e) => errors.push(e.message));
  pg.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 250));
  });
  pg.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('意外网络请求');
  });
  try {
    await pg.goto(target);
    await includes('main', '排好下一学期');
    a.equal(await pg.locator('.brand strong').innerText(), 'Quill');
    a.ok((await pg.title()).includes('Quill'));
    a.equal(await read(), null);
    await act('demo');
    await nav('bid');
    await pg.locator('.bid-entry details summary').first().click();
    await includes('main', '其中同师记录里');
    await includes('main', '压线仍有风险');
    await includes('main', '还差');
    await act('replay-course');
    await includes('dialog', '平均相差');
    await includes('dialog', '早年同学期');
    await includes('dialog', '误差在 10% 以内');
    await includes('dialog', '估成零才达标');
    await act('close');
    await act('review-plan');
    await includes('dialog', '现有分数能留多少余量');
    await includes('dialog', '庚老师');
    for (const width of [360, 768, 1340]) {
      await pg.setViewportSize({ width, height: 815 });
      a.ok(await pg.locator('.modal-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await act('preview-backup');
    await includes('dialog', '调整后重新分配');
    await includes('dialog', 'A 平台');
    await includes('dialog', 'B 平台');
    await includes('dialog', '→');
    await act('close');
    await includes('main', '己老师');
    await act('review-plan');
    await act('preview-backup');
    await act('apply-edits');
    await includes('main', '庚老师');
    await act('undo');
    await includes('main', '己老师');
    await act('fallback');
    await act('apply-edits');
    await nav('calendar');
    await pg.locator('#week').selectOption('5');
    await nav('progress');
    await includes('main', '成绩明细');
    await act('exit-demo');
    a.equal(await read(), null);
    console.log('示例、投分调整、课表与退出隔离通过');
    await act('profile');
    await fill('major', '虚构专业甲');
    await fill('year', '2030');
    await select('term', '4');
    await fill('goalTotal', 125);
    await fill('group', '方向');
    await fill('goal', 5);
    await act('save-profile');
    a.equal((await read()).profile.year, 2030);
    await act('import');
    const times = '课程序号,课程名称,教师,学期,平台,上课时间,考试时间\n' +
      'DELAY.01,时序核对,甲,4,A,周一1-2节 1-6周,2032-06-02 09:00-11:00';
    await fill('paste', times.replace('06-02','06-01'));
    await pg.evaluate(() => {
      const original = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function() {
        File.prototype.arrayBuffer = original;
        await new Promise(resolve => { window.finishRead = resolve; });
        return original.call(this);
      };
    });
    await pg.locator('#file').setInputFiles({
      name:'slow.csv', mimeType:'text/csv', buffer:Buffer.from(times.replace('06-02','06-03')),
    });
    await pg.waitForFunction(() => !!window.finishRead);
    a.equal(await pg.locator('[data-act=preview]').isDisabled(), true);
    await fill('paste', times);
    await pg.evaluate(() => window.finishRead());
    await act('preview');
    await pg.locator('[data-act=commit-import]').waitFor();
    await includes('#preview', '2032-06-02');
    await act('back-preview');
    await fill('paste', times.replace('06-02','06-04'));
    await act('preview');
    await pg.locator('[data-act=commit-import]').waitFor();
    await includes('#preview', '2032-06-04');
    await act('back-preview');
    a.equal((await read()).courses.length, 0);
    await pg.locator('#file').setInputFiles({
      name: '课程.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: workbook(),
    });
    await select('sheet', '1');
    await pg.waitForFunction(() => document.querySelector('#sheet-info')?.innerText.includes('2 行'));
    await act('preview');
    await includes('#preview', '示例材料');
    a.equal((await read()).courses.length, 0);
    await act('commit-import');
    a.doesNotMatch(JSON.stringify(await read()), /忽略身份字段/);
    await paste(
      '课程序号\t课程名称\t教师\t学期\t平台\t上课时间\t上课地点\t考试时间\nUIT01.01\t示例材料\t甲\t4\tA\t周一 1-2节 1-8周\t教室一\t考查\nUIT01.02\t示例材料\t乙\t4\tA\t周三 1-2节 1-8周\t教室二\t考查'
    );
    await click('article [data-act=detail]');
    await act('pick');
    a.equal((await read()).courses[0].pick, '4|UIT01.01');
    await paste('课程代码,课程序号,教师,最低权重,中选人数\nUIT01,UIT01.01,甲,31,44', 'history');
    await includes('main', '同课同师');
    await act('class-edit');
    await select('pref', 'keep');
    await fill('lock', '37');
    await act('save-class');
    a.match(await download('bid-csv'), /UIT01\.01,甲,A,37/);
    console.log('首次建档、双工作表、粘贴、选班、历史、锁分与导出通过');
    await nav('plan');
    await act('new');
    await fill('name', '交叉实验');
    await fill('code', 'UIX02');
    await fill('credit', '2');
    await select('type', '限选');
    await act('save-course');
    await click('dialog [data-act=class-edit]');
    await fill('teacher', '丙');
    await fill('section', 'UIX02.01');
    await select('pool', 'B');
    await fill('time', '周一 2-3节 2-9周');
    await click('[data-choose="1"]');
    await nav('calendar');
    await includes('main', '1 处冲突');
    await click('[data-act="detail"][data-code="UIX02"]');
    await click('dialog [data-act=class-edit]');
    await fill('teacher', '丁');
    await fill('section', 'UIX02.02');
    await fill('time', '周二 3-4节 1-8周');
    await select('pool', 'B');
    await click('[data-choose="0"]');
    await act('avoid');
    await includes('dialog', '丁');
    await act('apply-edits');
    a.equal((await read()).courses[1].pick, '4|UIX02.02');
    await act('undo');
    a.equal((await read()).courses[1].pick, '4|UIX02.01');
    await paste('课程代码,课程名称,学分,成绩,绩点,学期\nUIG01,已修示例,2,81,3.2,2');
    await includes('main', '成绩 81');
    await nav('plan');
    await pg.locator('#term').selectOption('2');
    await includes('main', '已修示例');
    a.equal(await pg.locator('.muted-course').count(), 1);
    await pg.locator('#term').selectOption('4');
    console.log('手工加课、冲突、换班、撤销、成绩与学期切换通过');
    const malicious = '<img src=x onerror=alert(1)>';
    await paste('课程代码\t课程名称\t学分\t建议学期\nUIT99\t' + malicious + '\t2\t4');
    await includes('main', malicious);
    a.equal(await pg.locator('main img').count(), 0);
    await act('import');
    await fill('paste', '课程代码,课程名称,学分\nBAD,错误,-3');
    await act('preview');
    await includes('dialog', '需要修正');
    await act('close');
    await pg.reload();
    await includes('main', '示例材料');
    await nav('data');
    const backup = await download('backup'),
      saved = JSON.parse(backup);
    a.equal(saved.courses.length, 4);
    await act('clear');
    await act('confirm');
    a.equal(await read(), null);
    await act('restore');
    await pg
      .locator('#restore-file')
      .setInputFiles({ name: '资料.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
    await pg.locator('dialog [data-act=confirm]').click();
    a.deepEqual((await read()).courses, saved.courses);
    await nav('help');
    await act('demo');
    await pg.reload();
    await includes('main', '虚构专业甲');
    const other = await browser.newContext({ offline: true });
    const tab = await other.newPage();
    await tab.goto(target);
    a.equal(await tab.evaluate((key) => localStorage.getItem(key), KEY), null);
    await other.close();
    console.log('文本转义、错误拦截、备份清空恢复、另一个用户空白启动通过');
    for (const width of [1440, 1024, 768, 390, 360]) {
      await pg.setViewportSize({ width, height: 805 });
      for (const k of ['plan', 'calendar', 'bid', 'progress', 'data', 'help']) {
        await nav(k);
        await isClean();
      }
    }
    console.log('5 种宽度、6 个页面均无整页横向溢出');
    const local = await ctx.newPage();
    await local.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<meta charset="utf-8"><table><tr><th>课程序号</th><th>课程名称</th><th>教师</th><th>学号</th></tr><tr><td>X1.01</td><td>虚构课程</td><td>示例教师</td><td>别读这列</td></tr></table>',
      })
    );
    const reader = readFile('build/reader.js').replace("/*ORIGIN*/''", "'https://eams.uestc.edu.cn'");
    await local.goto('https://eams.uestc.edu.cn/eams/test-fixture');
    const rows = await local.evaluate(reader);
    a.equal(rows.length, 1, await local.locator('table').innerText());
    a.equal(rows[0][1][0], 'X1.01');
    a.doesNotMatch(JSON.stringify(rows), /别读这列|学号/);
    await local.goto('https://example.invalid/test');
    a.deepEqual(await local.evaluate(reader), []);
    await local.close();
    console.log('离线教务样表白名单、非教务域拒绝读取通过');
    a.deepEqual(errors, []);
    console.log('离线端到端验证完成');
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
