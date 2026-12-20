'use strict';
const { test } = require('node:test');
const a = require('node:assert/strict');
const R = require('../web/rules'),
  M = require('../web/model'),
  E = require('../web/engine'),
  T = require('../web/import'),
  A = require('../web/adapter');
const course = (index, pool, ref = null, lock = null, credit = 2) => {
  const s = M.section(
    { term: 3, section: 'LAB' + index + '.01', pool, teacher: '教师' + index, min: ref, lock },
    8
  );
  return M.course(
    {
      name: '示例课' + index,
      code: 'LAB' + index,
      type: '必修',
      terms: [3],
      credit,
      pick: M.sk(s),
      sections: [s],
    },
    8
  );
};
const platform = (name, method = 'points', budget = 200, extra = {}) => ({
  ...R.blank(0, method, budget),
  name,
  ...extra,
});
function school(platforms, rows = [], shared = false, total = 300, full = false) {
  const d = M.empty();
  d.profile.term = 3;
  d.profile.rules = R.validate({ platforms, shared, total, full });
  d.courses = rows;
  return M.check(d);
}
test('旧备份不改变分平台预算，历史记录无授权能力', () => {
  const db = M.empty();
  delete db.profile.school;
  delete db.profile.rules;
  delete db.layouts;
  db.profile.approved = true;
  db.profile.consent = 'allow';
  db.profile.split = true;
  db.profile.term = 3;
  db.courses = [course(1, 'A', 32, 0), course(2, 'B', 40, 100)];
  const safe = M.check(db);
  a.equal(M.bids(safe).groups.length, 2);
  a.equal(M.bids(safe).groups[0].used, 0);
  a.doesNotMatch(JSON.stringify(safe), /approved|consent|allow/);
  db.profile.split = false;
  a.equal(M.bids(M.check(db)).groups.length, 1);
});
test('不同平台独立额度与非投分方式混合', () => {
  const p = [
    platform('核心', 'points', 400),
    platform('选修', 'points', 45),
    platform('运动', 'lottery'),
    platform('人文', 'first'),
    platform('专业', 'rank'),
    platform('项目', 'manual'),
  ];
  const x = school(
    p,
    p.map((r, i) => course(i, r.name, i ? 23 : 357))
  );
  const b = M.bids(x);
  a.equal(b.groups[0].budget, 400);
  a.ok(b.groups[0].used >= 358);
  a.equal(b.groups[1].budget, 45);
  a.ok(b.groups[1].used <= 45);
  a.deepEqual(
    b.other.map((g) => g.policy.method),
    ['lottery', 'first', 'rank', 'manual']
  );
  a.ok(b.other.every((g) => g.list.every((r) => r.forecast.unpriced)));
  a.equal(M.bids(M.check(JSON.parse(JSON.stringify(x)))).groups[0].used, b.groups[0].used);
});
test('共用预算不向抽签划拨，逐门检查上限和步长', () => {
  const p = [
    platform('通识', 'points', 300, { min: 5, max: 155, step: 5 }),
    platform('必修', 'points', 300, { min: 6, max: 150, step: 3 }),
    platform('实验', 'lottery'),
  ];
  const db = school(
    p,
    [course(1, '通识', 105), course(2, '必修', 121), course(3, '实验', 92, 87)],
    true,
    275,
    true
  );
  const r = M.bids(db);
  a.equal(r.groups.length, 1);
  a.equal(r.groups[0].used, 275);
  a.equal(r.groups[0].items.length, 2);
  for (const x of r.groups[0].items) {
    a.equal(x.points % x.policy.step, 0);
    a.ok(x.points >= x.policy.min && x.points <= x.policy.max);
  }
  a.equal(r.other.length, 1);
});
test('单平台自动处理未填平台，多平台未知班次保持待核', () => {
  const x = school([platform('自定')], [course(1, '', 150)]);
  a.equal(M.bids(x).missing.length, 0);
  a.equal(M.bids(x).groups[0].list[0].pool, '自定');
  x.profile.rules.platforms.push(platform('另一组'));
  a.equal(M.bids(x).missing.length, 1);
  a.equal(M.bids(x).groups.length, 0);
});
test('缺少资格不能静默生成不符合规则的建议', () => {
  const p = platform('艺术', 'points', 200, { min: 10, max: 125, step: 5, limit: 1, credits: 3 });
  let x = school([p], [course(1, '艺术', 21), course(2, '艺术', 38)]);
  a.match(M.bids(x).groups[0].error, /最多报/);
  x = school([p], [course(1, '艺术', 44, 21)]);
  a.match(M.bids(x).groups[0].error, /倍数/);
  x = school([p], [course(1, '艺术', 44, 130)]);
  a.match(M.bids(x).groups[0].error, /锁分/);
  x = school([p], [course(1, '艺术', 44, null, null)]);
  a.match(M.bids(x).groups[0].error, /缺少学分/);
  x = school([{ ...p, full: true }], [course(1, '艺术', 23)]);
  a.match(M.bids(x).groups[0].error, /用完/);
  x = school([p], [course(1, '艺术', 180)]);
  a.equal(M.bids(x).groups[0].items[0].points, 125);
  a.equal(M.bids(x).groups[0].summary.impossible.length, 1);
});
test('志愿顺序、限报门数和备注', () => {
  const x = school(
    [platform('方向', 'rank', 100, { limit: 2, note: '按意愿选择' })],
    [course(1, '方向'), course(2, '方向')]
  );
  x.courses[0].sections[0].order = 2;
  x.courses[1].sections[0].order = 1;
  a.equal(M.bids(x).other[0].list[0].code, 'LAB2');
  x.courses[1].sections[0].order = 2;
  a.match(M.bids(x).other[0].problems.join(''), /重复/);
});
test('规则校验拒绝同名、空平台、非法预算、无法满足的步长以及脚本式方法', () => {
  a.throws(() => school([platform('A平台'), platform('A')]), /重复/);
  a.throws(() => school([]), /平台数量/);
  a.throws(() => school([platform('x', 'points', 0)]), /总分/);
  a.throws(() => school([platform('x', 'points', 201, { step: 5, full: true })]), /步长/);
  a.throws(() => school([platform('x', 'eval')]), /选课方式/);
  a.equal(R.validate(R.preset('points', 64)).platforms.length, 64);
});
test('随机穷举核对每一级目标、可选余分和强制花完', () => {
  let seed = 101;
  function rnd(n) {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  }
  for (let i = 0; i < 640; i++) {
    const budget = 5 + rnd(26),
      full = !!rnd(2);
    const rows = Array.from({ length: 2 + rnd(3) }, () => {
      const step = 1 + rnd(4),
        floor = rnd(2) * step,
        cap = Math.floor((floor + rnd(budget - floor + 1)) / step) * step;
      return {
        policy: { full, step, floor, cap, budget },
        min: rnd(budget + 1),
        must: !!rnd(2),
        protected: rnd(5) === 0,
        urgentBid: !!rnd(2),
        lock: rnd(7) === 0 ? floor : null,
      };
    });
    // 独立枚举全部合法组合。把严格超过和压线分开计数，避免照抄求解器的编码。
    const wins = (r, v) => Number(v > r.min);
    const objectives = (bids) => {
      const scores = [];
      for (const accepts of [x => x.protected, x => x.must, x => x.urgentBid && !x.must, () => true]) {
        let strict = 0, tie = 0;
        rows.forEach((r, j) => {
          if (accepts(r)) {
            strict += wins(r, bids[j]);
            tie += Number(bids[j] === r.min);
          }
        });
        scores.push(strict, tie);
      }
      return [...scores, E.sum(rows.map((r, j) => E.value(r, bids[j], 'balanced'))), E.sum(bids)];
    };
    let best = null;
    const all = rows.map((r) => {
      const result = [];
      for (let v = r.lock ?? r.policy.floor; v <= (r.lock ?? r.policy.cap); v += r.policy.step)
        result.push(v);
      return result;
    });
    function search(bids, used) {
      if (used > budget) return;
      if (bids.length < rows.length) {
        for (const v of all[bids.length]) search([...bids, v], used + v);
        return;
      }
      if (full && used !== budget) return;
      const score = objectives(bids);
      const k = best ? score.findIndex((v, j) => Math.abs(v - best[j]) > 1e-10) : 0;
      if (!best || (k >= 0 && score[k] > best[k])) best = score;
    }
    search([], 0);
    const out = E.allocate(rows, budget);
    if (!best) {
      a.ok(out.error);
      continue;
    }
    a.ok(!out.error);
    const got = objectives(out.items.map(x => x.points));
    a.deepEqual(got.slice(0, 8), best.slice(0, 8));
    a.ok(Math.abs(got[8] - best[8]) < 1e-9);
    a.equal(out.used, best[9]);
    a.equal(out.strict, best[2]);
    for (const row of out.items) a.equal(row.points % row.policy.step, 0);
  }
});
test('大额预算限制计算量，采用近似时也满足硬性规则', () => {
  const x = school(
    [platform('X', 'points', 1000000, { min: 100, max: 250000, step: 5, full: true })],
    Array.from({ length: 15 }, (_, i) => course(i, 'X', 10000 * (i + 1)))
  );
  const b = M.bids(x).groups[0];
  a.equal(b.used, 1000000);
  a.ok(b.approximate);
  a.ok(b.items.every((r) => r.points % 5 === 0 && r.points >= 100 && r.points <= 250000));
});
test('不同学校的规则表只生成预览，保留原课程与锁分', () => {
  const x = school([platform('A')], [course(1, 'A', 140, 131)]);
  const raw =
    '平台名称,选课方式,预算模式,投分总数,单课最低分,投分步长,限报门数,必须用完\n专业,投分,共用,360,5,5,4,是\n方向,投分,共用,360,2,2,6,是\n体育,抽签,,,,,1,';
  const out = T.parse(raw, x);
  a.equal(out.kind, 'rules');
  a.deepEqual(out.errors, []);
  a.equal(x.profile.rules.platforms.length, 1);
  a.equal(out.next.profile.rules.platforms.length, 3);
  a.equal(out.next.profile.rules.total, 360);
  a.equal(out.next.profile.rules.full, true);
  a.deepEqual(out.next.courses, x.courses);
  a.ok(T.parse(raw.replace('方向,投分,共用,360', '方向,投分,共用,500'), x).errors.length);
  a.ok(T.parse('平台名称,选课方式\nA,未识别', x).errors.length);
});
test('中英文表头、近似列名、私密列排除与手动对应', async () => {
  const raw = [
    ['Course Code', 'Course Title', 'Credit Hours', 'Instructr', 'Platform', 'Student ID', '姓名'],
    ['QT100', 'Example', 2, '甲', '自选区', 'DO-NOT-STORE', 'EXCLUDE'],
  ];
  const m = T.detect(raw);
  a.equal(m.cols[3], 'teacher');
  a.deepEqual(m.fuzzy, [3]);
  a.ok(m.blocked[5] && m.blocked[6]);
  const r = T.parse(raw, M.empty());
  a.deepEqual(r.errors, []);
  a.equal(r.next.courses[0].sections[0].teacher, '甲');
  a.doesNotMatch(JSON.stringify(r.next), /DO-NOT-STORE|EXCLUDE/);
  m.cols[6] = 'teacher';
  a.throws(() => T.parse(raw, M.empty(), 'auto', 1, m), /列对应/);
  const k = await A.fingerprint(m.raw, 'a', 'auto'),
    l = await A.fingerprint(m.raw, 'b', 'auto');
  a.notEqual(k, l);
  a.equal(k.length, 64);
  a.throws(() => A.layouts([{ id: k, cols: ['__proto__'] }]));
});
test('限制教务入口协议、凭据、参数和内部来源，保留完整 HTTPS 来源和端口', () => {
  for (const site of [
    'http://campus.example.edu',
    'https://a:b@campus.example.edu/',
    'file:///local.html',
    'javascript:foo',
    'https://campus.example.edu/login?redirect=next',
    'https://quill-planner.invalid/',
    'https://localhost',
    'https://127.0.0.1',
    'https://school.org/#access',
    'https://school.edu/;jsessionid=xxx',
  ])
    a.throws(() => R.website(site), site);
  a.equal(R.website('campus.example.edu:8443/portal/'), 'https://campus.example.edu:8443/portal/');
});

test('可留余分时同时保住两门优先于恰好花光，强制花完仍遵守', () => {
  const rows = [
    { min: 44, protected: true, must: true, policy: { step: 15, floor: 15, cap: 45 } },
    { min: 39, policy: { step: 20, floor: 20, cap: 80 } },
  ];
  const opt = E.allocate(rows, 90);
  a.deepEqual(opt.items.map(x => x.points), [45, 40]);
  a.equal(opt.left, 5);
  for (const row of rows) row.policy.full = true;
  a.deepEqual(E.allocate(rows, 90).items.map(x => x.points), [30, 60]);
});
test('冲突的预算列必须明确选择，自动和记住的映射都不取第一列', () => {
  const x = M.empty();
  const raw = [['平台名称', '选课方式', '总分', '可用分数'], ['选修', '投分', 200, 100]];
  const m = T.detect(raw);
  for (const arg of [null, { ...m, saved: true }]) {
    a.throws(() => T.parse(raw, x, 'rules', 1, arg), /投分总数.*跳过/);
  }
  m.cols[2] = '';
  a.equal(T.parse(raw, x, 'rules', 1, m).next.profile.rules.platforms[0].budget, 100);
  a.equal(x.profile.rules, null);
});
test('已选课表不能让同课第二个教学班覆盖第一班，开课表仍可有多个班', () => {
  const h = ['课程代码', '课程名称', '课程序号', '上课时间', '学期'];
  const v = [['LAB1', '示例', 'LAB1.01', '周一1-2节 1-8周', 3],
    ['LAB1', '示例', 'LAB1.02', '周二1-2节 1-8周', 3]];
  for (const data of [v, v.slice().reverse(), [v[0], [...v[1].slice(0, 4), 4]]]) {
    const x = M.empty();
    a.match(T.parse([h, ...data], x, 'current').errors.join(''), /已选课表.*多/);
    a.equal(x.courses.length, 0);
    a.equal(T.parse([h, ...data], x, 'classes').next.courses[0].sections.length, 2);
  }
});
test('换班不破坏志愿顺序且应用前复核原班、目标班和规则', () => {
  const db = school([platform('方向', 'rank', 100, { limit: 2 })], [course(1, '方向'), course(2, '方向')]);
  const [x, y] = db.courses;
  x.sections[0].order = 1;
  y.sections[0].order = 2;
  x.sections[0].time = y.sections[0].time = '周一1-2节 1-8周';
  for (const [k, order] of [[2, 2], [3, 1], [4, 3]]) {
    x.sections.push({ ...x.sections[0], section:'LAB1.0' + k, time: '周二1-2节 1-8周', order });
  }
  const edit = M.avoid(db).edits[0];
  a.equal(edit?.section, 'LAB1.03');
  const action = [{ id: x.code, r: edit }];
  const next = M.applyEdits(db, action);
  a.equal(x.pick, '3|LAB1.01');
  a.equal(next.courses[0].pick, '3|LAB1.03');
  a.deepEqual(M.bids(next).other[0].problems, []);
  x.sections[2].order = 2;
  a.throws(() => M.applyEdits(db, action));
  x.sections[2].order = 1;
  x.sections[0].pref = 'keep';
  a.throws(() => M.applyEdits(db, action));
});
test('即使只设一个平台也不把外部明确的其他平台纳入', () => {
  const x = school([platform('A')], [course(1, 'B', 10), course(2, '', 20)]);
  a.deepEqual(M.bids(x).missing.map(r => r.code), ['LAB1']);
  a.deepEqual(M.bids(x).groups[0].items.map(r => r.code), ['LAB2']);
});
test('改平台后不可静默继承原平台投分、排序或独占', () => {
  const x = school([platform('A'), platform('B')], [course(1, 'A', 38, 40)]);
  const s = x.courses[0].sections[0];
  s.reservePool = true;
  s.order = 1;
  const raw = '课程代码,课程名称,课程序号,平台,学期\nLAB1,示例课1,LAB1.01,B,3';
  a.match(T.parse(raw, x, 'classes').errors.join(''), /平台.*变/);
  x.courses[0].pick = null;
  const after = T.parse(raw, x, 'classes').next.courses[0].sections[0];
  a.deepEqual([after.lock, after.min, after.order, after.reservePool], [null, null, null, false]);
  a.equal(s.lock, 40);
});

test('周次前置、后置、同日多段和无固定时间可辨，部分未知不丢已知冲突', () => {
  const t = '周一1-2节 1-8周', u = '9-16周 周一1-2节';
  a.equal(E.prepare({ time: u }).missingTime, false);
  a.equal(E.conflict({ time: t }, { time: u }).length, 0);
  for (const s of ['1-8周 周一1-2节', '1-8周周一第1-2节', '1-8周 星期一 1-2节'])
    a.equal(E.slots(s).slots[0].mask, 255);
  for (const s of ['1-8周 周一1-2节；9-16周 周三 3-4节', '周一1-2节 1-8周 周三3-4节 9-16周',
    '1-8周 周一1-2节 9-16周 周三3-4节', '周一1-2节 1-8周，周三3-4节 9-16周'])
    a.deepEqual(E.slots(s).slots.map(x => [x.day, x.mask]), [[1, 255], [3, 65280]]);
  a.equal(E.prepare({ time: '无固定时间' }).missingTime, false);
  const partly = E.prepare({ time: '待排；' + t });
  a.equal(partly.missingTime, true);
  a.ok(E.conflict(partly, { time: t }).length);
});

const F = require('../web/forecast');
test('时间外测试只用同期早年数据，一期逐条留出，手工值与本轮容量不得流入', () => {
  const x = { code: 'DEMO', enteredMin: 87, capacity: 2, policy: { budget: 100 } };
  const past = [10, 10, 70, 80].map((min, i) => ({
    code: x.code, teacher: '示例', section: 'S' + i, count: 100,
    year: i < 2 ? '2031-2032-1' : '2032-2033-1', min,
  }));
  const out = F.replay(x, past);
  a.equal(out.n, 2);
  a.equal(out.mae, 65);
  a.equal(out.maxUnder, 70);
  a.equal(out.chronological, true);
  a.equal(F.replay(x, past.slice(0, 2)).mae, 0);
  a.match(F.replay(x, past.slice(0, 1)).reason, /不足/);
  past[3].year = '2032-2033-2';
  a.match(F.replay(x, past).reason, /多个时期/);
  a.equal(F.predict(x, past).central, 87);
  a.equal(F.predict(x, past).reserve, null);
});
test('最后窗口用余量补高位，不侵占已有建议，不给可后选选修多加分', () => {
  const r = { t: 3, code: 'LABX', teacher: '甲', terms: [3], must: true,
    policy: { budget: 100, step: 1, cap: 100, floor: 1 } };
  r.forecast = F.predict(r, [0, 0, 0, 0, 7].map((min, i) =>
    ({ code: r.code, section: String(i), teacher: i ? '乙' : '甲', min })));
  const base = F.prepare(r);
  a.equal(base.maxBid, 2);
  a.equal(base.reserveMax, 8);
  a.equal(F.solve([r])[0].used, 8);
  a.equal(F.solve([{ ...r, must: false, terms: [3,4] }])[0].used, 1);
  a.equal(F.solve([{ ...r, lock: 1 }])[0].used, 1);
  a.equal(F.solve([r, { ...r, lock: 97 }])[0].items[0].points, 3);
  const unknown = { ...r, forecast: F.predict({ code:'none' }) };
  const both = F.solve([r, unknown])[0].items;
  a.deepEqual(both.map(x => x.points), [8, 92]);
  a.deepEqual(F.solve([r, { ...unknown, pref: 'keep' }])[0].items.map(x => x.points), [2, 98]);
});
test('缺必修时同平台未知线仅预留，预算比例遵守步长，代选和其他平台不受影响', () => {
  const x = school([platform('A', 'points', 200, { step: 5 }), platform('B')],
    [course(1, 'A'), course(2, 'A'), course(3, 'B')]);
  x.courses[0].pick = null;
  const r = M.review(x);
  a.deepEqual(r.pending.map(x => x.code), ['LAB1']);
  a.equal(r.items[0].points, 40);
  a.equal(r.items[0].provisional, true);
  a.equal(r.items[1].points, 200);
  x.courses[0].status = 'assigned';
  x.courses[0].taken = 3;
  a.equal(M.review(x).pending.length, 0);
  a.equal(M.review(x).items[0].points, 200);
  x.courses[0].status = 'open';
  x.courses[1].sections[0].lock = 190;
  a.equal(M.review(x).items[0].points, 190);
});
test('备选只比较同课同平台更低线，避开已确认冲突、未知时间、锁定和不想选的老师', () => {
  const db = school([platform('A', 'points', 100, { max: 25 }), platform('B')], [course(1, 'A', 30), course(2, 'B')]);
  const [x, y] = db.courses;
  y.status = 'assigned';
  y.taken = 3;
  y.sections[0].time = '周二1-2节 1-12周';
  y.sections[0].exam = '2031-06-01 09:00-11:00';
  x.sections[0].time = '周一1-2节 1-12周';
  for (const [i, v] of [{ pool: 'B' }, { pref: 'black' }, { lock: 2 }, { time: '' }, { reservePool: true },
    { time: y.sections[0].time }, { exam: y.sections[0].exam }, { min: 25 }, { min: 18 }].entries())
    x.sections.push({ ...x.sections[0], section: 'ALT' + i, min: 1, ...v });
  const r = M.review(db);
  a.equal(r.risk.length, 1);
  const alt = M.backup(db, r.risk[0]);
  a.equal(alt.section, 'ALT8');
  const m = [{ id:x.code, r:alt, from:x.pick }];
  a.equal(M.applyEdits(db, m).courses[0].pick, '3|ALT8');
  a.equal(x.pick, '3|LAB1.01');
  y.sections[0].time = x.sections[0].time;
  a.throws(() => M.applyEdits(db, m), /冲突/);
  x.sections[0].pref = 'keep';
  a.equal(M.backup(db, M.review(db).items[0]), null);
});
test('高位比较遵守单门上限、最低分、步长和锁定', () => {
  const policy = { step: 5, floor: 5, cap: 30 };
  const rows = [{ min: 19, points: 20, policy }, { min: 30, points: 30, policy },
    { min: 20, points: 20, lock: 20, policy }, { min: null, points: 5, policy }];
  const [one, three] = E.pressure(rows, 75);
  a.equal(one.possible, 1);
  a.equal(one.blocked, 2);
  a.equal(three.blocked, 2);
  a.equal(three.protectedCount, 0);
  a.equal(three.cost, 55);
});

test('学年学期分列先规范化再合并，成绩、课表、历史不跨错期', () => {
  const d = M.empty(); d.profile.year = 2030; d.profile.term = 4;
  for (const term of ['2', '第二学期', '第2学期', '２', '春季学期']) {
    const r = T.parse('课程代码,课程名称,学年,学期,考试时间\nLAB1,示例,2031–2032,' +
      term + ',2032-06-02 09:00-11:00', d, 'current');
    a.deepEqual(r.errors, []);
    a.equal(r.next.courses[0].taken, 4);
    a.match(r.changes[0].detail, /2032-06-02/);
  }
  const raw = '课程代码,课程序号,学年,学期,教师,最低权重\n' +
    'LAB1,LAB1.01,2030-2031,第一学期,示例,90\n' +
    'LAB1,LAB1.01,2030-2031,第二学期,示例,15\n' +
    'LAB1,LAB1.01,2031-2032,２,示例,70';
  const r = T.parse(raw, d, 'history');
  a.deepEqual(r.errors, []);
  a.deepEqual(r.next.history.map(x => x.year), ['2030-2031-1','2030-2031-2','2031-2032-2']);
  const row = M.priced(r.next)({t:4, code:'LAB1', section:'LAB1.01', teacher:'示例', pool:'A'});
  a.equal(row.forecast.n, 1);
  a.equal(row.forecast.central, 15);
  a.match(row.referenceWarning, /非往年同期/);
});
test('教师列留空不能继续继承旧教师必保、手录和锁分，缺整列允许增量补值', () => {
  const x = school([platform('A')], [course(1, 'A', 89, 92)]);
  const orig = x.courses[0].sections[0];
  orig.pref = 'keep';
  const raw = '课程序号,教师,课程容量\nLAB1.01,,62';
  a.match(T.parse(raw, x, 'classes').errors.join(''), /教师变更或留空/);
  const valid = T.parse('课程序号,课程容量\nLAB1.01,62', x, 'classes');
  a.deepEqual(valid.errors, []);
  a.equal(M.picked(valid.next.courses[0]).lock, 92);
  x.courses[0].pick = null;
  const cleared = T.parse(raw, x, 'classes').next.courses[0].sections[0];
  a.deepEqual([cleared.teacher, cleared.lock, cleared.pref, cleared.min], ['', null, 'normal', null]);
});

test('相同课程的同期判断支持斜线、全角、学年字样和中文学期，不采纳将来或错误年份', () => {
  const db = school([platform('A')], [course(1, 'A')]);
  db.profile.year = 2030;
  const sample = (year, min, i) => ({ code: 'LAB1', teacher: '甲', section: 'C' + i, year, min });
  db.history = ['2030-2031-2','２０３０／２０３１／２','2030至2031学年第二学期','2030—2031学年春季',
    '2031/2032/2','2030/2031/1','2031-2032-2','2030/2032/2','2038/2039/2'].map((y,i) => sample(y, i<4?6:90, i));
  const r=M.priced(db)({ t:4, code:'LAB1', pool:'A', teacher:'甲' });
  a.equal(r.forecast.n,4);
  a.equal(r.forecast.central,6);
  a.match(r.referenceWarning,/非往年同期/);
});
test('遮挡同年同课同班所有记录，零线严格计数，多年只在最后一个学年计分', () => {
  const row={code:'L',policy:{budget:100}};
  const h=(section,teacher,min,year='2032/2033/2')=>({ section,teacher,min,year,code:'L' });
  const old=[h('A','甲',0,'2031-2032-2'),h('B','乙',0,'２０３１／２０３２／２')];
  const out=F.replay(row,old.concat(h('A','甲',0),h('B','乙',10)));
  a.equal(out.chronological,true);a.equal(out.n,2);
  a.equal(out.within10,1);a.equal(out.positive,1);a.equal(out.positiveHits,0);
  const duplicates=[h('A','甲',0),h('A','乙',0),h('B','丙',50)];
  a.equal(F.replay(row,duplicates).mae,50);
  a.match(F.replay(row,duplicates.slice(0,2)).reason,/独立|不足/);
  a.match(F.replay(row,[h('A','甲',0,'2031-2033-1'),h('B','乙',0,'2031-2033-1')]).reason,/学年/);
});
test('同师两次记分相差半个预算时保留端点，手录优先，零门槛、未观测和超额分开', () => {
  const r={code:'SHOW',teacher:'甲',policy:{budget:200,step:5,margin:5}};
  const all=[0,180,0,0,0,0,0].map((min,i)=>({code:r.code,teacher:i<2?'甲':'乙',section:'A'+i,min}));
  const f=F.predict(r,all);
  a.equal(f.central,90);a.ok(f.low<=0&&f.high>=180);a.equal(f.method,'wide');
  a.equal(F.predict({...r,teacher:'乙'},all).central,0);
  a.equal(F.predict({...r,enteredMin:0},all).central,0);
  a.equal(F.predict(r,[{code:r.code,min:250}]).unpriced,true);
  a.equal(F.predict(r,all.slice().reverse()).central,90);
});
test('低于线、压线与严格超过分别计数，倒置收益也允许不花完，混合步长与锁分遵守约束',()=>{
  const r={min:2,policy:{floor:0,cap:10,step:2},utilityAt:x=>-x};
  const a1=E.allocate([{...r,lock:2},{...r,lock:4},{...r,lock:0}],12);
  a.equal(a1.allCovered,2);a.equal(a1.allStrict,1);
  const a2=E.allocate([{...r,min:null},{...r,min:null}],8);
  a.equal(a2.used,0);
  const a3=E.allocate([{...r,policy:{...r.policy,full:true}},{...r,policy:{floor:0,step:3,cap:9}}],11);
  a.equal(a3.used,11);a.equal(a3.items[0].points%2,0);a.equal(a3.items[1].points%3,0);
});

test('重新锁分、切换策略与偏好后，与从空白状态重算相同，区别必保与普通预留',()=>{
  const raw={t:3,terms:[3],must:true,code:'SAMPLE',teacher:'甲',policy:{budget:100,cap:100,step:1,floor:1,margin:1}};
  const history=[0,0,0,0,7].map((min,i)=>({code:raw.code,teacher:i?'乙':'甲',min}));
  const r={...raw,forecast:F.predict(raw,history)}, empty={...raw,code:'EMPTY',forecast:F.predict({code:'EMPTY'})};
  const s=F.solve([r,empty])[0];
  const next=F.solve(s.items,'strict')[0], fresh=F.solve([r,empty],'strict')[0];
  a.deepEqual(next.items.map(x=>x.points),fresh.items.map(x=>x.points));
  a.equal(next.score,fresh.score);
  a.deepEqual(F.solve([r,{...empty,pref:'red'}])[0].items.map(x=>x.points),[2,98]);
  const locked=F.solve([{...s.items[0],lock:9},s.items[1]])[0];
  a.equal(locked.used,100);a.equal(locked.items[0].points,9);
});
test('同一输入的升序合并与独立计数一致，检查容量修正后的相邻分档',()=>{
  for(const budget of [10,100,200,2500])for(const capacity of [2,30,100]){
    const r={code:'H',teacher:'甲',capacity,policy:{budget,margin:1}};
    const history=[0,0,1,1,2,budget-1,budget,budget].map((min,i)=>({code:r.code,min,teacher:i%2?'乙':'甲',section:'S'+i,count:80}));
    const f=F.predict(r,history);
    a.ok(Math.abs(E.sum(f.mass)-1)<1e-10);a.equal(f.mass.length,f.scenarios.length);
    a.ok(f.scenarios.every((x,j,s)=>x<=budget&&(!j||x>s[j-1])));
    a.deepEqual(f,F.predict(r,history.slice().reverse()));
    if(capacity===100) for(const [i,cut] of f.scenarios.entries()){
      const all=history.filter(h=>h.min===cut),same=all.filter(h=>h.teacher===r.teacher);
      a.ok(Math.abs((all.length/history.length+same.length)/5-f.mass[i])<1e-12);
    }
  }
});

test('同期班号和学期异写只记一次，冲突先停用，原表保持原值', () => {
  const db = school([platform('A')], [course(1,'A')]);
  db.profile.year=2030;
  const one={code:'LAB1',year:'2030-2031-2',section:'LAB1.01',teacher:'甲',min:7,count:21};
  const alias={...one,year:'２０３０／２０３１／２',section:'ＬＡＢ１．０１'};
  const two={...one,section:'LAB1.02',teacher:'乙',min:0};
  const row={code:'LAB1',teacher:'甲',section:'LAB1.01',pool:'A',t:4};
  db.history=[one,alias,two];
  const raw=structuredClone(db.history),y=M.priced(db)(row);
  a.equal(y.forecast.n,2);a.equal(y.evidence.length,2);
  a.match(y.referenceWarning,/重复/);a.deepEqual(db.history,raw);
  const z=F.replay(row,db.history);
  a.equal(z.n,2);a.equal(z.falseZero,1);a.equal(z.predictedZero,1);
  for(const conflict of [{min:36},{count:15}]){
    db.history=[one,{...alias,...conflict}];
    const r=M.priced(db)(row);a.equal(r.forecast.central,null);a.match(r.referenceWarning,/冲突/);
    db.history.reverse();a.equal(M.priced(db)(row).forecast.central,null);
    a.equal(M.priced(db)({...row,enteredMin:0}).forecast.central,0);
    a.equal(db.history.length,2);
  }
});
test('分数必须是整数或纯数字文本，异常数组不转换成真实门槛', () => {
  for(const v of [[0],[95],false,{},NaN])a.equal(E.validPoint(v),false);
  a.equal(E.validPoint('0'),true);a.equal(E.validPoint(0),true);
  a.equal(F.predict({code:'Z',enteredMin:[0]},[]).central,null);
});
test('学期待核明确提示并保留旧版仅含未标年记录的预留依据', () => {
  const db=school([platform('A')],[course(1,'A')]);
  db.history=[{code:'LAB1',teacher:'甲',section:'LAB1.01',year:'',min:5}];
  const q=M.priced(db)({code:'LAB1',teacher:'甲',pool:'A',t:3});
  a.equal(q.forecast.central,5);a.match(q.referenceWarning,/学期.*待核/);
});
