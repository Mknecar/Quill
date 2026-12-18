/* 单期小样本。只把教学班最低分视作一次阈值观测，中选人数不是报名人数。
 * 同课条件经验分布向同师分布部分汇聚，以容量变化做有界敏感性修正。
 * 不用个人喜好预测其他同学的热度。按学校配置分平台或合并求解。
 */
const Forecast = (() => {
  'use strict';
  const E = typeof module !== 'undefined' ? require('./engine') : Engine;

  function q(a, f) {
    if (!a.length) return null;
    const sorted = [...a].sort((a, b) => a - b),
      p = f * (sorted.length - 1),
      k = Math.floor(p);
    return sorted[k] + (sorted[Math.min(k + 1, sorted.length - 1)] - sorted[k]) * (p - k);
  }
  function mixCenter(a) {
    const p = q(a, 0.85);
    return 0.72 * q(a, 0.5) + (0.28 * E.sum(a, (x) => Math.min(x, p))) / a.length;
  }
  function predict(r, history = [], prior = []) {
    const budget = r.policy?.budget ?? 100;
    const cap = (x) => E.clamp(0, budget, Math.round(x));
    const code = r.code || E.courseKey(r.section);
    const all = history.filter((x) => x.code === code && E.validPoint(x.min));
    const teacher = E.teacherKey(r.teacher);
    const same = teacher ? all.filter((o) => E.teacherKey(o.teacher) === teacher) : [];
    const exact = same.find((x) => x.section === r.section);
    const manual = E.validPoint(r.enteredMin);
    const local = manual ? [{ min: +r.enteredMin }] : same;
    const direct = local.map((x) => +x.min);
    const dist = all.length ? all.map((x) => +x.min) : manual ? direct : [];
    // 缺同课样本时只分配可用预算。跨课的分位数不能代表这门课的线。
    if (!dist.length)
      return {
        central: null,
        low: null,
        high: null,
        goal: null,
        n: 0,
        same: 0,
        kind: '数据不足',
        strength: '无',
        unpriced: true,
        scenarios: [],
      };
    const share = direct.length
      ? manual
        ? 1
        : Math.min(0.92, 0.62 + (0.2 * direct.length) / (direct.length + 1) + (exact ? 0.08 : 0))
      : 0;
    const center = mixCenter(dist),
      own = direct.length ? mixCenter(direct) : center;
    const blend = share * own + (1 - share) * center;
    const seats = local.map((x) => +x.count).filter((n) => n > 0),
      priorWin = seats.length ? q(seats, 0.5) : null;
    const m = +r.capacity;
    // 去年实际中选不是去年容量。仅对确知容量改变带来的紧张程度做有限调整。
    const ratio = m > 0 && priorWin ? E.clamp(-0.25, 0.4, Math.log(priorWin / m)) : 0;
    const capacityEffect = ratio * (1 + Math.sqrt(blend)) * 1.35;
    const centerLine = cap(blend + capacityEffect);
    const width = Math.max(
      1.5,
      (q(dist, 0.8) - q(dist, 0.2)) * 0.65,
      direct.length > 1 ? (q(direct, 0.85) - q(direct, 0.15)) * 0.8 : 0
    );
    const spread =
      width * (direct.length ? 0.68 : 1) + (all.length ? 0 : 4) + Math.max(0, Math.sqrt(centerLine) * 0.42);
    const low = cap(centerLine - spread),
      high = cap(centerLine + spread);
    const scenarios = [
      low,
      centerLine,
      cap(centerLine + 1),
      cap(centerLine + Math.max(2, spread * 0.55)),
      high,
      cap(centerLine + spread * 1.6 + 1),
    ];
    return {
      central: centerLine,
      low,
      high,
      goal: Math.min(budget, centerLine + (r.policy?.margin ?? 1)),
      n: all.length,
      same: direct.length,
      kind: manual ? '手录参考' : same.length ? '同课同师' : '同课参考',
      strength: !same.length || direct.length < 2 ? '低' : '中',
      priorWin,
      capacityEffect: E.round(capacityEffect),
      scenarios,
    };
  }
  function riskUtility(row, x, mode) {
    const scen = row.forecast?.scenarios;
    if (!scen?.length) return null;
    const w =
      mode === 'edge'
        ? [0.1, 0.61, 0.18, 0.07, 0.03, 0.01]
        : mode === 'strict'
          ? [0.04, 0.16, 0.19, 0.2, 0.25, 0.16]
          : [0.09, 0.31, 0.23, 0.19, 0.12, 0.06];
    let hit = 0,
      loss = 0,
      tail = 0,
      remaining = 0.2;
    for (let i = scen.length - 1; i >= 0; i--) {
      const short =
        Math.max(0, Math.min(row.policy?.cap ?? 100, scen[i] + (row.policy?.margin ?? 1)) - x) /
        Math.max(1, scen[i] + 1);
      hit += w[i] * (x > scen[i] ? 1 : x === scen[i] ? 0.4 : 0);
      loss += w[i] * short;
      const part = Math.min(remaining, w[i]);
      tail += part * short;
      remaining -= part;
    }
    // 最差 20% 情景的条件尾部期望（离散 CVaR），与平均缺口共同计入。
    const tailWeight = mode === 'strict' ? 1.2 : mode === 'edge' ? 0.22 : 0.6;
    let u = 4 * hit - 0.35 * loss - (tailWeight * tail) / 0.2;
    u += 0.026 * (1 + 0.45 * Math.sqrt(row.min)) * Math.log1p(x);
    return E.priority(row) * u;
  }
  function windowRule(r) {
    // t 为本次规划学期，terms 是个人计划列出的学期。缺少窗口信息不擅自判为最后一次。
    const terms = [...new Set((r.terms || []).filter((t) => Number.isInteger(t) && t > 0 && t <= 12))],
      now = +r.t;
    const later = terms.filter((t) => t > now).length;
    if (r.reservePool) return { level: 'exclusive', later, label: '独占预算', extra: r.policy?.cap ?? 100 };
    if (!r.must && (later > 0 || r.canDelay))
      return { level: 'flex', later, label: later ? '以后还可选' : '有同组备选', extra: 1 };
    if (terms.includes(now) && !later && (r.must || r.urgent || terms.length === 1 || r.type === '限选'))
      return { level: 'last', later, label: terms.length === 1 ? '仅列本学期' : '最后计划学期', extra: 10 };
    if (terms.length) return { level: 'normal', later, label: '常规预留', extra: 3 };
    return { level: 'unspecified', later, label: '窗口待核', extra: 3 };
  }
  function protectLine(r, mode = r.mode || 'balanced') {
    const value = r.forecast?.central;
    if (!E.validPoint(value)) return null;
    const prev = E.present(r.oldMin) ? r.oldMin : r.min;
    // 默认分配也参考同师往年门槛。贴线模式保留原点估计，必保教师例外。
    if (
      windowRule(r).level !== 'flex' &&
      (mode !== 'edge' || r.pref === 'keep') &&
      r.ref &&
      E.validPoint(prev) &&
      !r.past &&
      !E.validPoint(r.enteredMin)
    ) {
      return Math.max(+prev, +value);
    }
    return +value;
  }
  function prepare(row, mode = 'balanced') {
    const f = row.forecast,
      old = row.min,
      rule = windowRule(row),
      line = protectLine(row, mode);
    const known = E.validPoint(line),
      base = known ? +line : 0;
    // 普通通识和可后选的课最多比预测高一分。无样本的灵活选修只留 1 分。
    // 紧迫班按本课波动范围多留 1 至 10 分。锁分由用户明确指定，独占预算需主动指定。
    const pad =
      rule.level === 'last' && known
        ? Math.max(1, Math.min(10, Math.ceil((f.high ?? base) - base)))
        : rule.extra;
    const cap = row.policy?.cap ?? 100,
      step = row.policy?.step ?? 1,
      margin = row.policy?.margin ?? 1;
    const bonus = rule.level === 'flex' ? margin : Math.max(pad, margin);
    const top =
      rule.level === 'exclusive'
        ? cap
        : known
          ? base + bonus
          : rule.level === 'flex'
            ? step
            : rule.level === 'last'
              ? cap
              : Math.max(3, step);
    const maximum = Math.min(cap, Math.max(row.policy?.floor ?? 1, Math.ceil(top / step) * step));
    const r = {
      ...row,
      mode,
      oldMin: old,
      min: known ? line : old,
      protected: row.pref === 'keep',
      windowPolicy: rule,
      maxBid: maximum,
      urgentBid: rule.level === 'last',
    };
    if (!known) return r;
    r.utilityAt = (i) => riskUtility(r, i, mode);
    return r;
  }
  function solve(rows, mode = 'balanced', split = true, budget = 100) {
    return E.solve(
      rows.map((r) => prepare(r, mode)),
      mode,
      split,
      budget
    ).map((s) =>
      s.error
        ? s
        : {
            ...s,
            items: s.items.map(({ utilityAt, utilities, ...r }) => ({
              ...r,
              forecastMin: r.min,
              min: r.oldMin,
              margin: r.delta,
              delta: E.validPoint(r.oldMin) ? r.points - r.oldMin : null,
            })),
          }
    );
  }
  function target(r) {
    const line = protectLine(r),
      step = r.policy?.step ?? 1,
      floor = r.policy?.floor ?? 1;
    if (E.present(r.lock)) return +r.lock;
    if (E.validPoint(line))
      return Math.max(
        floor,
        Math.min(r.policy?.cap ?? 100, Math.ceil((+line + (r.policy?.margin ?? 1)) / step) * step)
      );
    return E.validPoint(r.points) ? +r.points : floor;
  }
  function ceiling(rows, row, budget = 100) {
    if (E.present(row.lock)) return +row.lock;
    return Math.min(
      row.maxBid ?? row.policy?.cap ?? budget,
      Math.max(
        0,
        budget -
          E.sum(
            rows.filter((x) => x !== row),
            target
          )
      )
    );
  }
  function summarize(rows, budget = 100) {
    const need = E.sum(rows, target);
    const impossible = rows.filter(
      (r) =>
        (E.validPoint(protectLine(r)) &&
          +protectLine(r) + (r.policy?.margin ?? 1) > (r.policy?.cap ?? budget)) ||
        (E.present(r.lock) && E.validPoint(protectLine(r)) && +r.lock <= protectLine(r))
    );
    return { need, short: Math.max(0, need - budget), impossible };
  }
  function fallback(items, alternatives, occupied = [], budget = 100) {
    const need = E.sum(items, target),
      missing = need - budget;
    if (missing <= 0) return null;
    const overlaps = E.conflictChecker();
    const menu = items.map((r) => {
      const home = { r, price: target(r), change: 0, cost: 0, id: r.id };
      if (r.pref === 'keep' || r.protected || E.present(r.lock)) return [home];
      const variants = (alternatives[r.id] || []).filter(
        (a) =>
          a.current &&
          !a.changedTeacher &&
          !a.stale &&
          a.id === r.id &&
          a.uid !== r.uid &&
          a.pref !== 'black' &&
          a.pool === r.pool &&
          (!a.policy || a.policy.method === 'points') &&
          E.validPoint(a.forecast?.central) &&
          target(a) < target(r) &&
          !E.prepare(a).missingTime &&
          (!r.bundle || E.courseKey(r.section) === E.courseKey(a.section))
      );
      const result = variants.map((a) => ({
        r: a,
        price: target(a),
        change: 1,
        cost:
          (r.pref === 'red' && a.pref !== 'red' ? 8 : 0) +
          (a.forecast.strength === '低' ? 1 : 0) +
          (E.prepare(a).missingExam ? 1 : 0),
        id: r.id,
      }));
      if (!r.must && !r.bundle && r.canDelay && !r.urgent)
        result.push({ id: r.id, price: 0, r: null, change: 1, cost: r.pref === 'red' ? 20 : 5 });
      return [home, ...result.sort((a, b) => a.cost - b.cost || a.price - b.price)];
    });
    // 严格先少延期，再少换老师，然后比较偏好损失、节省过量。禁止牺牲指定教师和必修。
    const suffix = Array(menu.length + 1).fill(0);
    for (let i = menu.length - 1; i >= 0; i--)
      suffix[i] = suffix[i + 1] + Math.min(...menu[i].map((v) => v.price));
    const viable = menu.map((choices) =>
      choices.filter((v) => !v.r || !occupied.some((c) => overlaps(c, v.r)))
    );
    let answer = null,
      stack = [],
      nodes = 0,
      cut = false,
      tries = 0;
    function visit(i, cost, defer, changes, harm) {
      if (++nodes > 60000) {
        cut = true;
        return;
      }
      if (answer && (defer > answer.defer || (defer === answer.defer && changes > answer.changes))) return;
      if (cost + suffix[i] > budget) return;
      if (i === menu.length) {
        const score = [defer, changes, harm, budget - cost];
        if (
          !answer ||
          score.some(
            (v, i) => v < answer.score[i] && score.slice(0, i).every((z, k) => z === answer.score[k])
          )
        )
          answer = { defer, changes, score, cost, edits: stack.filter((x) => x.change), saved: need - cost };
        return;
      }
      for (const v of viable[i]) {
        if (++tries > 150000 || cut) {
          cut = true;
          break;
        }
        if (cost + v.price + suffix[i + 1] > budget) continue;
        if (v.r && stack.some((c) => c.r && overlaps(c.r, v.r))) continue;
        stack.push(v);
        visit(i + 1, cost + v.price, defer + (!v.r ? 1 : 0), changes + v.change, harm + v.cost);
        stack.pop();
      }
    }
    visit(0, 0, 0, 0, 0);
    return { need, missing, answer, nodes, cut, minimum: suffix[0], bestSavings: need - suffix[0] };
  }
  return {
    predict,
    solve,
    prepare,
    summarize,
    fallback,
    target,
    ceiling,
    protectLine,
    windowRule,
    riskUtility,
    q,
  };
})();
if (typeof module !== 'undefined') module.exports = Forecast;
