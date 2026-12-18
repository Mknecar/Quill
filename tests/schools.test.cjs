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
test('随机小规模穷举与动态规划对照，不超用且不遗漏可行总分', () => {
  let seed = 101;
  function rnd(n) {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  }
  for (let i = 0; i < 320; i++) {
    const budget = 5 + rnd(26),
      full = !!rnd(2);
    const rows = Array.from({ length: 2 + rnd(3) }, () => {
      const step = 1 + rnd(4),
        floor = rnd(2) * step,
        cap = Math.floor((floor + rnd(budget - floor + 1)) / step) * step;
      return {
        policy: { full, step, floor, cap, budget },
        min: rnd(budget + 1),
        must: true,
        lock: rnd(7) === 0 ? floor : null,
      };
    });
    let best = -1,
      strict = -1;
    function search(k, used, wins) {
      if (used > budget) return;
      if (k === rows.length) {
        if (!full || used === budget) {
          if (used > best) {
            best = used;
            strict = wins;
          } else if (used === best) strict = Math.max(strict, wins);
        }
        return;
      }
      const x = rows[k],
        r = x.policy;
      for (let v = x.lock ?? r.floor; v <= (x.lock ?? r.cap); v += r.step)
        search(k + 1, used + v, wins + Number(v > x.min));
    }
    search(0, 0, 0);
    const out = E.allocate(rows, budget);
    if (best === -1) {
      a.ok(out.error);
      continue;
    }
    a.equal(out.used, best);
    a.equal(out.strict, strict);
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
