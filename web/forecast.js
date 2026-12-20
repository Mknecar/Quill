/* 单期小样本。只把教学班最低分视作一次阈值观测，中选人数不是报名人数。
 * 同课条件经验分布向同师分布部分汇聚，以容量变化做有界敏感性修正。
 * 不用个人喜好预测其他同学的热度。按学校配置分平台或合并求解。
 */
const Forecast = (() => {
  'use strict';
  const E = typeof module !== 'undefined' ? require('./engine') : Engine;

  function sortedQ(sorted, f) {
    if (!sorted.length) return null;
    const p = f * (sorted.length - 1), k = Math.floor(p);
    return sorted[k] + (sorted[Math.min(k+1,sorted.length-1)] - sorted[k]) * (p-k);
  }
  function q(a, f) { return sortedQ([...a].sort((x,y)=>x-y), f); }
  function mixCenter(a) {
    const p = sortedQ(a, 0.85);
    return 0.72 * sortedQ(a, 0.5) + (0.28 * E.sum(a, (x) => Math.min(x, p))) / a.length;
  }
  function predict(r, history = [], prior = []) {
    const budget = r.policy?.budget ?? 100;
    const cap = (x) => E.clamp(0, budget, Math.round(x));
    const code = r.code || E.courseKey(r.section);
    const all = history.filter((x) => x.code === code && E.validPoint(x.min) && +x.min <= budget);
    const teacher = E.teacherKey(r.teacher);
    const same = teacher ? all.filter((o) => E.teacherKey(o.teacher) === teacher) : [];
    const exact = r.section && same.some((x) => classKey(x.section) === classKey(r.section));
    const manual = E.validPoint(r.enteredMin) && +r.enteredMin <= budget;
    const local = manual ? [{ min: +r.enteredMin }] : same;
    const direct = local.map((x) => +x.min).sort((x,y)=>x-y);
    const dist = all.length ? all.map((x) => +x.min).sort((x,y)=>x-y) : manual ? direct : [];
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
    const ratio = Number.isFinite(m) && m > 0 && priorWin ? E.clamp(0, 0.4, Math.log(priorWin / m)) : 0;
    const capacityEffect = ratio * (1 + Math.sqrt(blend)) * 1.35;
    // 同班同师和手录保持原口径；其余少量向中位数收缩，防单个极端班拉偏。
    const original = cap(blend + capacityEffect), mid = sortedQ(dist, 0.5);
    const anchor = manual || exact ? original :
      cap(0.75 * original + 0.125 * (mid + (direct.length ? sortedQ(direct, 0.5) : mid) + 2 * capacityEffect));
    const wide = !manual && budget > 0 && direct.length === 2 && direct[1] - direct[0] >= budget / 2;
    const zero = !manual && direct.length && direct.at(-1) === 0;
    const centerLine = wide ? cap((direct[0] + direct[1]) / 2 + capacityEffect) :
      zero ? cap(capacityEffect) : anchor;
    const ranked = dist;
    const upperOrder = tau => cap(ranked[Math.min(ranked.length, Math.ceil((ranked.length + 1) * tau)) - 1] +
      capacityEffect);
    const reserve = manual || all.length < 2 ? null : { balanced: upperOrder(0.8), strict: upperOrder(0.9) };
    const width = Math.max(
      1.5,
      (sortedQ(dist, 0.8) - sortedQ(dist, 0.2)) * 0.65,
      direct.length > 1 ? (sortedQ(direct, 0.85) - sortedQ(direct, 0.15)) * 0.8 : 0
    );
    const spread =
      width * (direct.length ? 0.68 : 1) + (all.length ? 0 : 4) + Math.max(0, Math.sqrt(centerLine) * 0.42);
    const low = cap(Math.min(centerLine - spread, wide ? direct[0] : anchor)),
      high = cap(Math.max(centerLine + spread, wide ? direct[1] : anchor));
    const empirical = manual
      ? { scenarios: [centerLine] }
      : distribution(dist, direct, v => cap(v + capacityEffect));
    return {
      central: centerLine,
      anchor,
      method: manual ? 'manual' : wide ? 'wide' : zero ? 'zero' : 'pooled',
      original,
      reserve,
      low,
      high,
      goal: Math.min(budget, centerLine + (r.policy?.margin ?? 1)),
      n: all.length,
      same: direct.length,
      kind: manual ? '手录参考' : same.length ? '同课同师' : '同课参考',
      strength: !same.length || direct.length < 2 ? '低' : '中',
      priorWin,
      capacityEffect: E.round(capacityEffect),
      ...empirical,
      courseStress: manual ? null : cap(sortedQ(dist, 0.8) + capacityEffect),
    };
  }
  // 价格计算和历史核对使用完全相同的学期解析。无年份的旧表保持可用。
  function academicTerm(value) {
    const raw = String(value ?? '').normalize('NFKC').replace(/[\s第]/g, '')
      .replace(/[–—~至/]/g, '-').replace(/学年|年度/g, '').replace(/(?:学期|季)$/, '');
    const m = raw.match(/^(\d{4})-(\d{4})-?([12一二上下秋春])$/);
    if (m) return +m[2] === +m[1] + 1
      ? {year: +m[1], term: /^[1一上秋]$/.test(m[3]) ? 1 : 2} : {invalid: true};
    const year = raw.match(/^(\d{4})(?:-(\d{4}))?$/);
    if (year) return year[2] && +year[2] !== +year[1]+1 ? {invalid: true} : {year: +year[1]};
    return /^\d{4}/.test(raw) ? {invalid: true} : null;
  }
  const classKey = v => String(v ?? '').normalize('NFKC').trim().toUpperCase();

  // 只合并能确定为同一学期、同一教学班的记录，不改写原始资料。
  // 同一班的重复记录不能给估计加权。两种互相冲突的数字都保留在原表，等待核对。
  function historyBatch(data) {
    const grouped = new Map(), rows = [];
    let duplicates = 0, conflicts = 0, undated = 0;
    for (const h of data) {
      const when = academicTerm(h.year), section = classKey(h.section);
      if (!when?.term) undated++;
      if (!when?.term || !section) { rows.push(h); continue; }
      const key = JSON.stringify([h.code, when.year, when.term, section]);
      const prior = grouped.get(key);
      if (prior === undefined) {
        grouped.set(key, rows.length);
        rows.push(h);
        continue;
      }
      const old = rows[prior];
      if (!old) continue;
      if (+h.min !== +old.min || (E.present(old.count) && E.present(h.count) && +old.count !== +h.count)) {
        rows[prior] = null;
        conflicts++;
        continue;
      }
      duplicates++;
      const a = E.teacherKey(old.teacher), b = E.teacherKey(h.teacher);
      const joint = a === b ? old.teacher : [...new Set([a,b].flatMap(t=>t.split('/')).filter(Boolean))].sort().join('/');
      rows[prior] = { ...old, teacher: joint, count: old.count ?? h.count };
    }
    return { rows: rows.filter(Boolean), duplicates, conflicts, undated };
  }

  // 按课程复核。能排序的同期历史只用更早的学年训练，只有一期时做表内留一。
  function replay(r, history) {
    const budget = r.policy?.budget ?? 100;
    const batch = historyBatch(history.filter(h => h.code === r.code && E.validPoint(h.min)));
    const data = batch.rows.filter(h => +h.min <= budget);
    if (data.length < 2) return { reason: '可用同课样本不足两条，暂时不能试算误差。' };
    if (data.length > 240) return { reason: '可用记录超过 240 条，请缩小到可比较的同期数据后再试。' };
    const dates = data.map(x => academicTerm(x.year));
    if (dates.some(x => x?.invalid)) return { reason: '学年或学期无法识别，请先核对年份。' };
    const chronological = dates.every(x => x?.term) && new Set(dates.map(x => x.term)).size === 1 &&
      new Set(dates.map(x => x.year)).size > 1;
    const last = chronological ? Math.max(...dates.map(x => x.year)) : null;
    const periods = new Set(dates.map((v,i) => v ? v.year + '-' + (v.term || '') : data[i].year || ''));
    if (!chronological && periods.size > 1)
      return { reason: '历史包含多个时期，无法确认均为同一学期。仅对同一期或标准学年学期的同期数据试算。' };
    const errors = [];
    let within10=0, positive=0, positiveHits=0, predictedZero=0, falseZero=0;
    const ids=data.map(x=>classKey(x.section));
    for (const [i, h] of data.entries()) {
      if (chronological && dates[i].year !== last) continue;
      // 同一期同班的另一教师行也须遮住，避免用同一班的已知结果作答。
      const rest = data.filter((_, j) => chronological ? dates[j].year < last :
        j !== i && (!ids[i] || ids[i] !== ids[j]));
      const f = predict({ policy: r.policy, code: h.code, section: h.section, teacher: h.teacher }, rest);
      if (!E.validPoint(f.central)) continue;
      const error = f.central - h.min;
      const hit = 10 * Math.abs(error) <= +h.min;
      if (f.central === 0) { predictedZero++; if (+h.min > 0) falseZero++; }
      errors.push(error);
      within10 += +hit;
      if (+h.min > 0) { positive++; positiveHits += +hit; }
    }
    if (!errors.length) return { reason: '没有可独立验证的教学班。' };
    return { n: errors.length, chronological, last, within10, positive, positiveHits, predictedZero, falseZero,
      mae: E.sum(errors, x => Math.abs(x)) / errors.length,
      within: errors.filter(x => Math.abs(x) <= 1).length,
      under: errors.filter(x => x < 0).length,
      maxUnder: Math.max(0, ...errors.map(x => -x)) };
  }
  // 同课各班共占一份，同师每班额外占一份，不将加权记录算作新增样本。
  function distribution(dist, same, adjust) {
    const scenarios = [], mass = [], weight = 1 / dist.length;
    for (const v of dist) {
      const line = adjust(v);
      if (scenarios.at(-1) !== line) {
        scenarios.push(line);
        mass.push(0);
      }
      mass[mass.length-1] += weight;
    }
    let j=0;
    for (const v of same) {
      const line=adjust(v);
      while (j+1 < scenarios.length && scenarios[j] < line) j++;
      mass[j]++;
    }
    for (let i=0; i<mass.length; i++) mass[i]/=same.length+1;
    return { scenarios, mass };
  }
  function quantile(f, tau) {
    if (!f?.mass?.length) return null;
    let cumulative = 0;
    for (let i = 0; i < f.mass.length; i++) {
      cumulative += f.mass[i];
      if (cumulative + 1e-12 >= tau) return f.scenarios[i];
    }
    return f.scenarios.at(-1);
  }
  function guard(r, mode = r.mode || 'balanced') {
    const rule = windowRule(r);
    if (rule.level === 'flex' || mode === 'edge' ||
        !(r.must || r.pref === 'keep' || rule.level === 'last')) return null;
    return quantile(r.forecast, mode === 'strict' ? 0.8 : 2 / 3);
  }
  // 预先累计尾部质量和折算系数。避免在大预算下对每个出分重扫全部记录。
  function scorer(row, mode) {
    const f = row.forecast, lines = f?.scenarios;
    if (!lines?.length) return () => null;
    const n = lines.length, margin = Math.max(1, row.policy?.margin ?? 1);
    const total = new Float64Array(n + 1), ratio = new Float64Array(n + 1),
      tail = new Float64Array(n + 1);
    for (let i = n - 1; i >= 0; i--) {
      const w = f.mass?.[i] ?? 1 / n;
      total[i] = total[i + 1] + w;
      ratio[i] = ratio[i + 1] + w / (lines[i] + margin);
      const part = Math.min(w, Math.max(0, 0.2 - total[i + 1]));
      tail[i] = tail[i + 1] + part / (lines[i] + margin);
    }
    function firstAtLeast(x) {
      let lo = 0, hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (lines[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    const weight = mode === 'strict' ? 1.2 : mode === 'edge' ? 0.22 : 0.6;
    const base = row.forecastMin ?? row.min ?? f.central, priority=E.priority(row);
    const safety = E.validPoint(row.guardLine) ? +row.guardLine + margin : 0;
    return x => {
      const start = firstAtLeast(x), hit = 1 - total[start];
      const j = margin === 1 ? start : firstAtLeast(x - margin + 1);
      const loss = total[j] - x * ratio[j];
      const worst = Math.min(0.2, total[j]) - x * tail[j];
      const gap = safety ? Math.max(0, 1 - x / safety) : 0;
      const buffer = 1 / Math.max(1, x - base);
      return priority * (4 * hit - 0.35 * loss - weight * worst / 0.2 - gap - buffer);
    };
  }
  function riskUtility(row, x, mode) {
    return scorer(row, mode)(x);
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
    const protectedCenter = mode !== 'edge' && windowRule(r).level !== 'flex' && E.validPoint(r.forecast.original)
      ? Math.max(+r.forecast.original, +value, r.forecast.anchor ?? 0) : +value;
    // 默认分配也参考同师往年门槛。贴线模式保留原点估计，必保教师例外。
    if (
      windowRule(r).level !== 'flex' &&
      (mode !== 'edge' || r.pref === 'keep') &&
      r.ref &&
      E.validPoint(prev) &&
      !r.past &&
      !E.validPoint(r.enteredMin)
    ) {
      return Math.max(+prev, protectedCenter);
    }
    return protectedCenter;
  }
  function prepare(row, mode = 'balanced') {
    // 再次计算已展示的草案时，旧边际、教师参考和上限不能反过来影响这次求解。
    if (Object.hasOwn(row, 'forecastMin')) {
      const { forecastMin, oldMin, margin, windowPolicy, maxBid, reserveMax, guardLine, floorBid,
        points, provisional, urgentBid, protected: pinned, loss, gain, delta, utilityAt, utilities, ...source } = row;
      row = source;
    }
    const f = row.forecast,
      old = row.min,
      rule = windowRule(row),
      line = protectLine(row, mode);
    const known = E.validPoint(line),
      base = known ? +line : 0;
    // 普通通识和可后选的课最多比预测高一分。无样本的灵活选修只留 1 分。
    // 紧迫班按本课波动范围多留 1 至 10 分。锁分由用户明确指定，独占预算需主动指定。
    const guardLine = guard(row, mode);
    const stress = mode === 'edge' ? base : (f?.courseStress ?? base);
    const upper = Math.max(f?.high ?? base, (guardLine ?? base) + 1, stress + 1);
    const pad =
      rule.level === 'last' && known
        ? Math.max(1, Math.min(10, Math.ceil(upper - base)))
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
    let maximum = Math.min(cap, Math.max(row.policy?.floor ?? 1, Math.ceil(top / step) * step));
    const provisional = !!(row.incomplete && f?.unpriced && rule.level !== 'exclusive' &&
      !row.policy?.full && !E.present(row.lock));
    if (provisional) maximum = Math.min(maximum, Math.max(row.policy?.floor ?? 1, reserveFloor(row, mode)));
    const rank = f?.reserve?.[mode];
    const reserveMax = known && rule.level === 'last' && E.validPoint(rank) && !E.present(row.lock)
      ? Math.max(maximum, Math.min(cap, Math.ceil(Math.min(base + 10, rank + margin) / step) * step))
      : maximum;
    const r = {
      ...row,
      mode,
      guardLine,
      reserveMax,
      provisional,
      oldMin: old,
      min: known ? line : old,
      protected: row.pref === 'keep',
      windowPolicy: rule,
      maxBid: maximum,
      urgentBid: rule.level === 'last',
    };
    if (!known) return r;
    r.utilityAt = scorer(r, mode);
    return r;
  }
  function reserveFloor(r, mode) {
    const step = r.policy?.step ?? 1;
    const share = mode === 'strict' ? 0.23 : mode === 'edge' ? 0.13 : 0.18;
    return Math.ceil((r.policy?.budget ?? 100) * share / step - 1e-10) * step;
  }
  function solve(rows, mode = 'balanced', split = true, budget = 100) {
    const prepared = rows.map(r => prepare(r, mode));
    return E.solve(prepared, mode, split, budget).map(s => {
      if (s.error) return s;
      // 第二次求解只增加最后窗口的高位保护，不从已定价课程、必保或手动锁分扣钱。
      const canMove = r => r.forecast?.unpriced && !E.present(r.lock) &&
        r.windowPolicy.level === 'last' && r.pref !== 'keep' && r.pref !== 'red';
      let result = s;
      if (!s.items.some(r => r.policy?.full) && s.items.some(r => r.reserveMax > r.maxBid) &&
          (s.left || s.items.some(r => canMove(r) && r.points > reserveFloor(r, mode)))) {
        const expanded = s.items.map(r => ({
          ...r,
          maxBid: r.reserveMax,
          floorBid: canMove(r) ? Math.min(r.points, Math.max(r.policy?.floor ?? 1, reserveFloor(r, mode))) : r.points,
        }));
        const next = E.allocate(expanded, budget, mode);
        if (!next.error) result = { ...next, pool: s.pool };
      }
      return {
        ...result,
        items: result.items.map(({ utilityAt, utilities, floorBid, ...r }) => ({
          ...r,
          forecastMin: r.min,
          min: r.oldMin,
          margin: r.delta,
          delta: E.validPoint(r.oldMin) ? r.points - r.oldMin : null,
        })),
      };
    });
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
    const step = row.policy?.step ?? 1;
    const available = Math.max(0, budget - E.sum(rows.filter(x => x !== row), target));
    return Math.min(row.maxBid ?? row.policy?.cap ?? budget, Math.floor(available / step) * step);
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
      if (r.pref === 'keep' || r.protected || E.present(r.lock) || r.reservePool) return [home];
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
          target(a) > protectLine(a) &&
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
    academicTerm,
    historyBatch,
    classKey,
    replay,
    solve,
    prepare,
    summarize,
    fallback,
    target,
    ceiling,
    protectLine,
    windowRule,
    quantile,
    guard,
    riskUtility,
    q,
  };
})();
if (typeof module !== 'undefined') module.exports = Forecast;
