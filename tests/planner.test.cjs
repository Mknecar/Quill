'use strict';
const { test } = require('node:test'),
  a = require('node:assert/strict');
const E = require('../web/engine'),
  M = require('../web/model'),
  F = require('../web/forecast'),
  T = require('../web/import');
const db = () =>
  M.check({
    ...M.empty(),
    profile: { year: 2030, term: 4, count: 8, goal: 130, groups: [{ name: '方向', goal: 5 }] },
  });
function parse(raw, start = db(), kind = 'auto') {
  const result = T.parse(raw, start, kind);
  a.deepEqual(result.errors, []);
  return result.next;
}
const csv =
  '课程代码,课程名称,学分,课程性质,建议学期,模块\nP101,棱镜实验,3,必修,4,基础\nP102,地貌研究,2,限选,46,方向\nP103,光栅绘画,3,选修,"3,4,5",方向';
test('新用户完全空白，入学年级决定学年', () => {
  const v = M.empty();
  a.deepEqual(v.courses, []);
  a.deepEqual(v.history, []);
  a.equal(v.profile.goal, null);
  a.equal(v.profile.major, '');
  a.equal(E.termNo(4, 2030), '2031-2032-2');
  a.equal(E.termLabel(12), '大六下');
});
test('两个专业和不同修业年限使用独立配置', () => {
  const x = parse(csv),
    y = db();
  y.profile = M.profile({ year: 2031, term: 10, count: 10, major: '示例乙' });
  const z = parse('课程代码\t课程名称\t建议学期\nU1\t测试工程\t10', y);
  a.equal(z.courses.length, 1);
  a.deepEqual(z.courses[0].terms, [10]);
  a.equal(x.courses.length, 3);
  a.deepEqual(x.courses[1].terms, [4, 6]);
  a.deepEqual(x.courses[2].terms, [3, 4, 5]);
  a.throws(() => M.check({ ...z, profile: { ...z.profile, count: 8, term: 8 } }), /学期/);
});
test('教务学年、中文学期、范围和学期数校验', () => {
  const p = db().profile;
  for (const t of ['2031-2032-2', '2031-2032学年 第2学期', '大二下', '第4学期'])
    a.deepEqual(T.termList(t, p), [4]);
  a.deepEqual(T.termList('1、3-6', p, true), [1, 3, 4, 5, 6]);
  a.throws(() => T.termList('2020-2021-1', p), /学期/);
  a.throws(() => T.termList('9', p), /学期/);
  a.throws(() => T.termList('2031-2033-1', p), /连续/);
});
test('支持逗号、双引号、跨行和 UTF-8 标记', () => {
  const rows = [
    ['列一', '列二'],
    ['风,景', '第一行\n第二行'],
    ['表"格', '空'],
  ];
  a.deepEqual(T.delimited('\uFEFF' + T.csv(rows)), rows);
  a.throws(() => T.delimited('A,B\n"abc,d'), /引号/);
  a.match(T.csv([['=1+1', '@abc', '-3', '+calc']]), /^'=1\+1,'@abc,'-3,'\+calc$/);
});
test('预览阶段不改原资料，忽略无关身份列，重复表格无增量', () => {
  const before = db(),
    raw = '姓名,学号,课程代码,课程名称,学分,无关列\n绝不写入,TEST-ONLY,P101,测试课程,2,任意字段';
  const out = T.parse(raw, before);
  a.equal(out.changes.length, 1);
  a.equal(before.courses.length, 0);
  a.doesNotMatch(JSON.stringify(out.next), /绝不写入|TEST-ONLY|任意字段/);
  const again = T.parse(raw, out.next);
  a.equal(again.changes.length, 0);
  a.equal(again.identical, 1);
});
test('同名不同课程不合并，同代码多班可选，重导保留手工锁定', () => {
  let x = parse(csv);
  x = parse(
    '课程序号,课程名称,教师,平台,学期,上课时间\nP101.01,棱镜实验,甲,A,4,周三 1-2节 1-8周\nP101.02,棱镜实验,乙,A,4,周三 3-4节 1-8周\nZ1.01,棱镜实验,乙,B,4,无',
    x
  );
  const c = x.courses[0];
  a.equal(x.courses.length, 4);
  a.equal(c.sections.length, 2);
  M.select(c, c.sections[0]);
  c.sections[0].lock = 42;
  const again = parse('课程序号,课程名称,教师,课程容量\nP101.01,棱镜实验,甲,56', x);
  a.equal(M.picked(again.courses[0]).lock, 42);
  a.equal(M.picked(again.courses[0]).capacity, 56);
  a.match(T.parse('课程序号,课程名称,教师\nP101.01,棱镜实验,丙', again).errors[0], /教师变更/);
});
test('错误行与重复成绩可见，缺失平台绝不默认投入 A', () => {
  const out = T.parse('课程代码,课程名称,学分,状态\nX1,例一,3,已修\nX2,例二,-1,已修\nX1,例一,3,未修', db());
  a.equal(out.errors.length, 2);
  const x = parse('课程序号,课程名称,教师\nX1.01,课程,甲');
  M.select(x.courses[0], x.courses[0].sections[0]);
  a.equal(M.bids(x).missing.length, 1);
  a.equal(M.bids(x).groups.length, 0);
  x.profile.split = false;
  a.equal(M.bids(x).groups.length, 1);
});
test('成绩、培养方案、已选课表和投分状态互不混算', () => {
  let x = parse(csv);
  x = parse('课程代码,学年学期,成绩,绩点\nP101,2031-2032-1,86,3.5\nP102,2031-2032-1,40,0', x);
  x = parse('课程序号,课程名称,学分,学期,平台,教师\nP103.02,光栅绘画,3,4,B,乙', x, 'current');
  let s = M.progress(x);
  a.equal(s.done, 3);
  a.equal(s.now, 3);
  a.equal(s.remain, 127);
  a.equal(s.gpa, 2.1);
  a.equal(s.groups.find((g) => g.id === '方向').after, 2);
  a.equal(M.bids(x).groups.length, 0);
  a.equal(M.schedule(x, 3).length, 1);
  a.equal(M.schedule(x, 4).length, 1);
  x.courses[2].status = 'assigned';
  a.equal(M.bids(x).groups.length, 0);
  a.equal(M.progress(x).now, 3);
  x = parse(csv, x);
  a.equal(x.courses[0].status, 'done');
  a.equal(M.bids(x).excluded.length, 1);
});
test('建议按模块缺口选课，不擅自替用户选班', () => {
  const x = parse(csv);
  const result = M.suggest(x);
  a.equal(result.must.length, 1);
  a.equal(result.extra.length, 2);
  x.profile.groups[0].goal = 3;
  a.deepEqual(
    M.suggest(x).extra.map((c) => c.code),
    ['P103']
  );
  x.courses[2].status = 'done';
  x.courses[2].taken = 3;
  a.equal(M.suggest(x).extra.length, 0);
  a.equal(M.schedule(x).length, 0);
});
test('手录权重为零与没有历史权重严格区分', () => {
  const x = { code: 'M1', teacher: '甲', section: 'M1.01', t: 4, terms: [4, 6] };
  a.equal(F.predict(x).central, null);
  a.equal(F.predict({ ...x, enteredMin: 0 }).central, 0);
  const h = [
    { code: 'M1', teacher: '乙', section: 'M1.02', min: 26 },
    { code: 'M1', teacher: '甲', section: 'M1.01', min: 18 },
  ];
  a.equal(F.predict(x, h).kind, '同课同师');
  a.equal(F.predict(x, h).same, 1);
  a.equal(F.predict({ ...x, code: 'T1', section: 'T1.01' }, h).unpriced, true);
  a.equal(F.predict({ ...x, enteredMin: 32 }, h).central, 32);
});
test('三个平台独立，独占与锁分冲突有明确提示', () => {
  const x = parse(
    '课程代码,课程名称,学期,课程序号,教师,平台,参考权重\nA1,一,4,A1.01,甲,A,90\nB1,二,4,B1.01,乙,B,95\nC1,三,4,C1.01,丙,C,24\nA2,四,4,A2.01,丁,A,20'
  );
  x.courses.forEach((c) => M.select(c, c.sections[0]));
  let r = M.bids(x);
  a.deepEqual(
    r.groups.map((g) => g.pool),
    ['A', 'B', 'C']
  );
  a.ok(r.groups.every((g) => g.used <= 100));
  x.courses[0].sections[0].reservePool = true;
  a.match(M.bids(x).groups[0].error, /独占/);
  x.courses[0].sections[0].reservePool = false;
  x.courses[0].sections[0].lock = 100;
  a.match(M.bids(x).groups[0].error, /超出/);
  x.courses[3].sections[0].lock = 0;
  a.equal(M.bids(x).groups[0].used, 100);
});
test('能延期和只列本期分别限制溢价，锁分由使用者决定', () => {
  let x = { code: 'H1', t: 4, terms: [2, 4, 6, 8], enteredMin: 14, must: false };
  x.forecast = F.predict(x);
  const solve = (row) => F.solve([row], 'balanced', false)[0].items[0];
  a.equal(solve(x).points, 15);
  a.equal(solve({ ...x, lock: 78 }).points, 78);
  const single = solve({ ...x, terms: [4] });
  a.ok(single.points > 15 && single.points <= 24);
  a.equal(solve({ ...x, forecast: F.predict({ code: 'Z' }) }).points, 1);
});
test('可复算的小预算穷举对照，必保优先且恰好覆盖时无多投', () => {
  const rows = [
      { must: true, min: 2 },
      { must: true, min: 4 },
    ],
    cost = E.allocate(rows, 8);
  a.deepEqual(
    cost.items.map((r) => r.points),
    [3, 5]
  );
  a.equal(cost.strict, 2);
  a.equal(cost.allStrict, 2);
  const x = E.allocate(
    [
      { protected: true, min: 8 },
      { must: true, min: 4 },
    ],
    10
  );
  a.equal(x.items[0].points, 9);
  for (let max = 3; max < 16; max++) {
    const r = E.allocate(rows, max);
    let count = 0;
    for (let i = 1; i < max; i++) count = Math.max(count, +(i > 2) + (max - i > 4));
    a.equal(r.strict, count);
    a.equal(r.used, max);
  }
});
test('冲突检测覆盖周次、单双周、不同学期及考试交叠', () => {
  const x = { t: 3, time: '周三 1-3节 1-15周(单)' },
    y = { t: 3, time: '周三 2-4节 2-16周(双)' };
  a.equal(E.conflict(x, y).length, 0);
  a.equal(E.conflict(x, { ...x, t: 4 }).length, 0);
  a.equal(E.conflict(x, x).length, 1);
  a.equal(
    E.conflict({ ...x, exam: '2031-02-05 09:00-11:00' }, { ...y, exam: '2031-02-05 10:30-12:00' })[0].kind,
    '考试'
  );
  a.ok(E.prepare({ time: '待排', exam: '未知' }).missingTime);
  a.ok(E.exam('2031-02-31 10:00-11:00').unknown);
  a.equal(E.slots('周一 1-2节 1-8周；周三 3-4节 1-8周').slots.length, 2);
});
test('备份只恢复有效字段，阻止重复代码、缺失班次和无效学分', () => {
  const x = parse(csv);
  a.deepEqual(M.check(JSON.parse(JSON.stringify(x))), x);
  const copy = structuredClone(x);
  copy.identity = 'ignored';
  copy.courses[0].token = 'dummy';
  a.deepEqual(M.check(copy), x);
  a.throws(() => M.check({ schema: 2 }), /备份/);
  a.throws(() => M.check({ ...x, courses: [...x.courses, x.courses[0]] }), /代码/);
  a.throws(() => M.course({ ...x.courses[0], pick: '4|x' }, 8), /班/);
  a.throws(() => M.course({ ...x.courses[0], credit: NaN }, 8), /学分/);
});

test('只有完成情况时不推断修读学期，详细成绩能补全实际学期', () => {
  let x = parse(csv);
  x = parse('代码,名称,学分,通过否\nP101,棱镜实验,3,是', x);
  a.equal(x.courses[0].taken, null);
  a.equal(M.progress(x).done, 3);
  a.equal(M.schedule(x).length, 0);
  x = parse('课程代码,学年学期,成绩,绩点\nP101,2030-2031-2,83,3.4', x);
  a.equal(x.courses[0].taken, 2);
  a.equal(M.progress(x).gpa, 3.4);
  const update = parse('代码,名称,学分,通过否\nP101,棱镜实验,3,是', x);
  a.equal(update.courses[0].taken, 2);
});
test('上一年的同教师参考不跨课程错误传播，手录和独占规则可组合', () => {
  let x = parse('课程序号,课程名称,教师,学期,平台\nH1.01,试验课,甲,4,B\nH2.01,实验二,甲,4,C');
  x = parse('课程序号,教师,最低权重,中选人数,历史学期\nH1.01,甲,33,50,2030-2031-2', x);
  x.courses.forEach((c) => M.select(c, c.sections[0]));
  x.courses[0].sections[0].reservePool = true;
  const res = M.bids(x).groups;
  a.equal(res[0].items[0].forecast.central, 33);
  a.equal(res[0].used, 100);
  a.ok(res[1].items[0].forecast.unpriced);
});
test('备用方案不会更换必保老师，避开同时间其他平台的课', () => {
  let x = parse(
    '课程序号,课程名称,教师,学期,平台,参考权重,上课时间\nA1.01,第一课,甲,4,A,70,周三 1-2节 1-8周\nA1.02,第一课,乙,4,A,12,周五 1-2节 1-8周\nA2.01,第二课,丙,4,A,55,周二 1-2节 1-8周\nA2.02,第二课,丁,4,A,11,周一 1-2节 1-8周\nB1.01,第三课,戊,4,B,31,周一 1-2节 1-8周'
  );
  x.courses.forEach((c) => M.select(c, c.sections[0]));
  x.courses[0].sections[0].pref = 'keep';
  a.equal(M.bids(x).groups[0].fallback.answer, null);
  x.courses[2].sections[0].time = '周四 1-2节 1-8周';
  a.equal(M.bids(x).groups[0].fallback.answer.edits[0].r.teacher, '丁');
});
test('学分推荐为独立候选，不会超过明确的学期目标或重复占用一门课', () => {
  const x = parse(csv);
  x.profile.limit = 5;
  a.equal(M.suggest(x).extra.length, 1);
  a.equal(M.suggest(x).extra[0].credit, 2);
  a.deepEqual(
    M.subset([{ c: { credit: 2 }, score: 1 }], 6, 8).map((c) => c.credit),
    [2]
  );
});
test('输入规模较大时仍能去重、合并并给出完整预览', () => {
  const raw = [
    '代码,课程名称,建议学期,学分,课程性质,模块',
    ...Array.from(
      { length: 1200 },
      (_, i) => 'BULK' + i + ',批量示例' + i + ',' + ((i % 8) + 1) + ',2,选修,模块' + (i % 12)
    ),
  ].join('\n');
  const x = parse(raw);
  a.equal(x.courses.length, 1200);
  a.equal(T.parse(raw, x).identical, 1200);
  a.equal(M.progress(x).groups.filter((g) => g.list.length > 0).length, 12);
  a.equal(M.progress(x).groups[0].remain, 5);
});

test('历史分布保留零与满分，手录单值和无记录均不补造样本', () => {
  const row = { code: 'TEST', teacher: '甲', must: true, t: 4, terms: [4] };
  const history = [0, 1, 10, 100].map((min, i) => ({
    code: 'TEST', teacher: i === 0 ? '甲' : '乙', min, count: 20
  }));
  const f = F.predict(row, history);
  a.deepEqual(f.scenarios, [0, 1, 10, 100]);
  a.deepEqual(f.mass, [0.625, 0.125, 0.125, 0.125]);
  a.equal(F.guard({ ...row, forecast: f }), 1);
  a.equal(F.guard({ ...row, forecast: f }, 'strict'), 10);
  a.equal(F.guard({ ...row, forecast: f }, 'edge'), null);
  a.equal(F.predict({ ...row, enteredMin: 0 }, history).mass, undefined);
  a.ok(F.predict(row, []).unpriced);
  a.equal(F.predict({ ...row, capacity: 50 }, history).central, f.central);
});
test('加速的尾部评分与逐档计算一致，自定义步长和目标余量不影响严格过线判定', () => {
  const row = { code: 'X', t: 2, terms: [2, 4], policy: { cap: 300, budget: 300, floor: 0, step: 5, margin: 5 } };
  const history = [0, 20, 50, 50, 90, 100, 300].map(min => ({ code: 'X', min }));
  const r = F.prepare({ ...row, forecast: F.predict(row, history) });
  for (let x = 0; x <= 300; x += 5) {
    const losses = history.map(h => Math.max(0, 1 - x / (h.min + 5))).reverse();
    const tail = (losses[0] + 0.4 * losses[1]) / 1.4;
    const score = 4 * history.filter(h => x > h.min).length / 7 - 0.35 * E.sum(losses) / 7
      - 0.6 * tail - 1 / Math.max(1, x - r.min);
    a.ok(Math.abs(r.utilityAt(x) - E.priority(r) * score) < 1e-9);
  }
});
