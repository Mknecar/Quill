/* 本地资料格式。白名单重建每条记录，导入、恢复和编辑共用同一套校验。 */
const Model = (() => {
  'use strict';
  const E = typeof module !== 'undefined' ? require('./engine') : Engine;
  const F = typeof module !== 'undefined' ? require('./forecast') : Forecast;
  const R = typeof module !== 'undefined' ? require('./rules') : Rules;
  const A = typeof module !== 'undefined' ? require('./adapter') : Adapter;
  const STATUS = {
    open: '未修',
    done: '已修',
    taking: '在修',
    assigned: '已代选',
    failed: '未通过',
    omit: '暂不考虑',
  };
  const PREF = { normal: '普通', red: '优先', keep: '必保', black: '避开' };
  const TYPES = ['必修', '限选', '选修', '待核'];
  const MODES = { edge: '贴线', balanced: '均衡', strict: '稳妥' };
  const assert = (ok, msg) => {
    if (!ok) throw new Error(msg);
  };
  const txt = (v, n = 80) => {
    assert(v == null || ['string', 'number'].includes(typeof v), '文字格式不正确');
    const s = String(v ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
      .trim();
    assert(s.length <= n, '单项文字超过 ' + n + ' 个字符');
    return s;
  };
  const number = (v, max, title, integer = false, min = 0) => {
    if (!E.present(v)) return null;
    const s = txt(v, 16).normalize('NFKC');
    assert(
      /^\d+(?:\.\d{1,2})?$/.test(s) && +s >= min && +s <= max && (!integer || Number.isInteger(+s)),
      title + '应为 ' + min + ' 到 ' + max + (integer ? ' 的整数' : ' 的数字')
    );
    return +s;
  };
  const array = (v, max, title) => {
    assert(Array.isArray(v) && v.length <= max, title + '格式错误或超出 ' + max + ' 项');
    return v;
  };
  const codeKey = (v) => {
    const code = E.normalized(txt(v, 50));
    assert(/^[A-Z0-9][\w./+-]{0,49}$/.test(code), '请核对课程代码');
    return code;
  };
  function profile(p) {
    const year = number(p.year, 2100, '入学年份', true, 1990),
      count = number(p.count, 12, '学期数', true, 2),
      term = number(p.term, count, '规划学期', true, 1);
    assert(year && count && term, '请填写入学年份、学制和规划学期');
    const groups = array(p.groups || [], 80, '模块目标').map((g) => {
      const name = txt(g.name, 60),
        goal = number(g.goal, 600, '模块学分');
      assert(name && goal !== null, '模块名称和目标学分需一起填写');
      return { name, goal };
    });
    assert(new Set(groups.map((g) => g.name)).size === groups.length, '同一模块只需设置一次');
    return {
      major: txt(p.major, 60),
      year,
      count,
      term,
      goal: number(p.goal, 600, '毕业学分'),
      limit: number(p.limit, 80, '每学期目标学分', false, 1),
      groups,
      split: p.rules ? !p.rules.shared : p.split !== false,
      rules: p.rules ? R.validate(p.rules) : null,
      school: R.school(p.school ?? {}),
      mode: Object.hasOwn(MODES, p.mode) ? p.mode : 'balanced',
    };
  }
  function empty() {
    const d = new Date(),
      year = d.getFullYear() - (d.getMonth() < 7 ? 1 : 0);
    return {
      schema: 1,
      profile: profile({ year, count: 8, term: d.getMonth() < 7 ? 2 : 1 }),
      courses: [],
      history: [],
      updated: null,
      imported: null,
      verified: {},
      layouts: [],
    };
  }
  function section(s, count) {
    const term = number(s.term, count, '教学班学期', true, 1);
    assert(term, '请提供教学班学期');
    const pool = R.poolText(s.pool),
      pref = s.pref || 'normal';
    assert(Object.hasOwn(PREF, pref), '教师偏好无法识别');
    return {
      term,
      section: txt(s.section, 64),
      teacher: txt(s.teacher),
      time: txt(s.time, 500),
      place: txt(s.place, 200),
      exam: txt(s.exam, 160),
      pool,
      pref,
      order: number(s.order, 3000, '志愿顺序', true, 1),
      lock: number(s.lock, R.MAX, '锁定分数', true),
      capacity: number(s.capacity, 100000, '容量', true),
      min: number(s.min, R.MAX, '参考权重', true),
      reservePool: s.reservePool === true,
    };
  }
  const sk = (s) => s.term + '|' + s.section;
  const picked = (c) => c.sections.find((s) => sk(s) === c.pick);
  const closed = (c) => ['done', 'taking', 'assigned'].includes(c.status);
  function course(c, count) {
    const code = codeKey(c.code),
      name = txt(c.name, 120),
      type = c.type || '待核',
      status = c.status || 'open',
      group = txt(c.group, 60) || '未分组';
    assert(name, '请填写课程名称');
    assert(TYPES.includes(type), '请选择课程性质');
    assert(Object.hasOwn(STATUS, status), '课程状态无法识别');
    const terms = [
      ...new Set(array(c.terms || [], 12, '开课学期').map((t) => number(t, count, '学期', true, 1))),
    ].sort((a, b) => a - b);
    assert(!terms.includes(null), '学期不能为空');
    const sections = array(c.sections || [], 400, '教学班').map((s) => section(s, count));
    assert(new Set(sections.map(sk)).size === sections.length, '同一学期的课程序号重复，请填写不同班号');
    const pick = txt(c.pick, 72) || null,
      taken = number(c.taken, count, '修读学期', true, 1);
    if (pick)
      assert(
        sections.some((s) => sk(s) === pick),
        '所选教学班不存在'
      );
    if (['taking', 'assigned'].includes(status)) assert(taken, '在修或代选课需要修读学期');
    if (['taking', 'assigned', 'done'].includes(status) && pick)
      assert(sections.find((s) => sk(s) === pick).term === taken, '班次与修读学期不一致');
    return {
      code,
      name,
      type,
      status,
      group,
      terms,
      sections,
      pick: status === 'omit' ? null : pick,
      taken,
      credit: number(c.credit, 80, '学分'),
      score: txt(c.score, 32),
      gp: number(c.gp, 10, '绩点'),
    };
  }
  function historical(h) {
    return {
      code: codeKey(h.code),
      teacher: txt(h.teacher),
      section: txt(h.section, 64),
      year: txt(h.year, 32),
      min: number(h.min, R.MAX, '最低权重', true),
      count: number(h.count, 100000, '中选人数', true),
    };
  }
  const hk = (h) => JSON.stringify([h.code, E.teacherKey(h.teacher), h.section, h.year]);
  function check(db) {
    assert(db && db.schema === 1 && db.profile, '需要 Quill 导出的备份文件');
    const p = profile(db.profile),
      courses = array(db.courses, 3000, '课程').map((c) => course(c, p.count)),
      history = array(db.history, 20000, '历史记录').map(historical);
    assert(new Set(courses.map((c) => c.code)).size === courses.length, '同一门课请合并到一个课程代码');
    assert(courses.reduce((n, c) => n + c.sections.length, 0) <= 16000, '教学班过多，请缩小导入范围');
    assert(
      history.every((h) => h.min !== null) && new Set(history.map(hk)).size === history.length,
      '历史记录缺少分数或有重复项'
    );
    const stamp = (v) =>
      v && typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
    const verified = {};
    for (const k of ['plan', 'classes', 'grades', 'history', 'current', 'rules']) {
      const d = stamp(db.verified?.[k]);
      if (d) verified[k] = d;
    }
    return {
      schema: 1,
      profile: p,
      courses,
      history,
      updated: stamp(db.updated),
      imported: stamp(db.imported),
      verified,
      layouts: A.layouts(db.layouts),
    };
  }
  function options(c, t) {
    return c.sections.filter((s) => s.term === t);
  }
  function active(c, t) {
    if (closed(c)) return c.taken === t;
    return !!c.pick && picked(c)?.term === t;
  }
  function visible(c, t) {
    return (
      active(c, t) ||
      c.terms.includes(t) ||
      options(c, t).length > 0 ||
      (!c.terms.length && !c.sections.length && !closed(c))
    );
  }
  function select(c, s) {
    assert(!closed(c) && c.status !== 'omit', '该课已修、在修、代选或已搁置，请先修改状态');
    assert(s && c.sections.some((v) => sk(v) === sk(s)), '请选择教学班');
    c.pick = sk(s);
  }
  function row(c, s, t) {
    return {
      id: c.code,
      code: c.code,
      name: c.name,
      group: c.group,
      type: c.type,
      must: c.type === '必修',
      terms: c.terms,
      credit: c.credit,
      t,
      uid: c.code + '@' + (s ? sk(s) : t),
      status: c.status,
      current: true,
      canDelay: c.terms.some((x) => x > t),
      ...s,
      enteredMin: s?.min ?? null,
      min: null,
      confirmed: closed(c),
    };
  }
  function schedule(db, t = db.profile.term) {
    return db.courses
      .filter((c) => active(c, t))
      .map((c) => row(c, picked(c) || options(c, t).find((s) => !s.section), t));
  }
  function priced(db) {
    const map = new Map();
    for (const h of db.history) {
      if (!map.has(h.code)) map.set(h.code, []);
      map.get(h.code).push(h);
    }
    return (r) => {
      const policy = R.effective(db.profile, r.pool),
        bid = R.isBid(policy);
      const history = bid ? map.get(r.code) || [] : [];
      const verified = history.filter(h => {
        const date = F.academicTerm(h.year);
        if (!date) return true;
        if (date.invalid) return false;
        const season = (r.t ?? db.profile.term) % 2 ? 1 : 2;
        const academicYear = db.profile.year + Math.floor(((r.t ?? db.profile.term) - 1) / 2);
        return (!date.term || date.term === season) && date.year < academicYear;
      });
      const batch = F.historyBatch(verified);
      const list = batch.rows.filter(h => E.validPoint(h.min) && h.min <= policy.budget);
      const outside = bid && E.present(r.enteredMin) && r.enteredMin > policy.budget;
      const x = { ...r, policy, enteredMin: bid && !outside ? r.enteredMin : null };
      const f = F.predict(x, outside ? [] : list);
      const exact = list.filter(
        (h) =>
          r.teacher &&
          r.section &&
          E.teacherKey(h.teacher) === E.teacherKey(r.teacher) &&
          F.classKey(h.section) === F.classKey(r.section)
      ).sort((a, b) => b.min - a.min)[0];
      return {
        ...x,
        mode: db.profile.mode,
        forecast: f,
        // 保留原始班次作对照，内部的加权档位不算新增样本。
        evidence: f.mass ? list : [],
        ref: !!exact,
        min: outside ? null : (x.enteredMin ?? exact?.min ?? null),
        referenceWarning: outside
          ? '手录参考超过当前总分，已停用'
          : [verified.length !== history.length ? '已排除非往年同期记录' : '',
              batch.duplicates ? '同班重复记录已合并' : '',
              batch.conflicts ? '有冲突的同班记录已停用' : '',
              batch.undated ? '部分历史学期待核' : '',
              list.length !== batch.rows.length ? '已忽略超过当前总分的历史' : ''].filter(Boolean).join(' · '),
        pool: policy?.name || r.pool,
      };
    };
  }
  function platformProblems(rows, policy) {
    const errors = [];
    if (policy.limit && rows.length > policy.limit)
      errors.push(R.label(policy.name) + ' 最多报 ' + policy.limit + ' 门，当前 ' + rows.length + ' 门');
    if (policy.credits && rows.some((x) => x.credit === null))
      errors.push(R.label(policy.name) + ' 有课程缺少学分，无法核对上限');
    if (policy.credits && E.round(E.sum(rows, (x) => x.credit)) > policy.credits)
      errors.push(
        R.label(policy.name) +
          ' 最多报 ' +
          policy.credits +
          ' 学分，当前 ' +
          E.round(E.sum(rows, (x) => x.credit)) +
          ' 学分'
      );
    if (R.isBid(policy))
      for (const row of rows) {
        const problem = R.checkLock(row.lock, policy);
        if (problem) errors.push(row.name + ' 的' + problem);
      }
    if (policy.method === 'rank') {
      const order = rows.filter((x) => x.order != null).map((x) => x.order);
      if (new Set(order).size !== order.length) errors.push('同一平台的志愿顺序不能重复');
      if (policy.limit && order.some((i) => i > policy.limit)) errors.push('志愿序号超过平台限报门数');
    }
    return errors;
  }
  function missingMust(db) {
    const t = db.profile.term;
    return db.courses.filter(c => c.type === '必修' && !closed(c) && !c.pick &&
      c.status !== 'omit' && (c.terms.includes(t) || options(c, t).length));
  }
  function bids(db, includeFallback = true) {
    const p = db.profile,
      rules = R.get(p),
      t = p.term,
      price = priced(db),
      all = schedule(db);
    const draft = all.filter((r) => !r.confirmed).map(price),
      excluded = all.filter((r) => r.confirmed),
      missing = draft.filter((r) => !r.policy);
    const pending = missingMust(db);
    const needs = new Set();
    for (const c of pending) {
      const choices = options(c, t);
      if (!choices.length) needs.add(null);
      for (const s of choices) {
        const rule = R.effective(p, s.pool);
        if (!rule || R.isBid(rule)) needs.add(rule?.name ?? null);
      }
    }
    for (const r of draft) r.incomplete = needs.has(null) || needs.has(r.pool) ||
      (rules.shared && needs.size > 0) || missing.length > 0;
    const grouped = new Map(),
      other = [];
    for (const x of rules.platforms) {
      const policy = R.effective(p, x.name);
      const list = draft.filter((r) => r.policy?.name === x.name);
      if (!list.length) continue;
      const problems = platformProblems(list, policy);
      if (!R.isBid(policy)) {
        const priority = (r) =>
          r.pref === 'keep' ? 10 : r.pref === 'red' ? 5 : r.pref === 'black' ? -10 : r.must ? 3 : 0;
        list.sort(
          (a, b) =>
            (a.order ?? Infinity) - (b.order ?? Infinity) ||
            priority(b) - priority(a) ||
            a.code.localeCompare(b.code)
        );
        const occupied = new Set(list.map((r) => r.order).filter(Boolean));
        let seq = 1;
        for (const r of list) {
          while (occupied.has(seq)) seq++;
          r.suggestedOrder = r.order ?? seq++;
        }
        if (policy.method === 'rank') list.sort((a, b) => a.suggestedOrder - b.suggestedOrder);
        other.push({ pool: x.name, policy, list, problems });
        continue;
      }
      const group = rules.shared ? '合计' : x.name;
      if (!grouped.has(group))
        grouped.set(group, {
          pool: group,
          budget: policy.budget,
          full: policy.full,
          list: [],
          policies: [],
          problems: [],
        });
      const g = grouped.get(group);
      g.list.push(...list);
      g.problems.push(...problems);
      g.policies.push(policy);
    }
    const byCode = new Map(db.courses.map((c) => [c.code, c]));
    const groups = [...grouped.values()].map((base) => {
      const { list, budget } = base,
        exclusive = list.find((r) => r.reservePool);
      if (exclusive && list.length > 1)
        return { ...base, error: exclusive.name + ' 已设为独占预算，请先移出共用该预算的其他草案或取消独占' };
      if (base.problems.length) return { ...base, error: base.problems.join('。') };
      const result = F.solve(list, p.mode, false, budget)[0];
      if (result.error) return { ...base, error: result.error };
      const summary = F.summarize(result.items, budget);
      let fallback = null;
      if (includeFallback && summary.short && list.length <= 40 && !base.full) {
        const alt = Object.create(null);
        for (const current of list) {
          const c = byCode.get(current.code);
          alt[c.code] = options(c, t)
            .filter((s) => !s.reservePool && !E.present(s.lock))
            .map((s) => price(row(c, s, t)))
            .filter((r) => r.policy?.name === current.policy.name && R.isBid(r.policy));
        }
        fallback = F.fallback(
          result.items,
          alt,
          all.filter((a) => !list.some((b) => b.code === a.code)),
          budget
        );
      }
      return { ...result, ...base, summary, fallback };
    });
    return { groups, other, missing, excluded, pending };
  }
  function review(db, result = bids(db, false)) {
    const all = schedule(db);
    const inspect = E.inspect(all, db.profile.limit ?? Infinity);
    const items = result.groups.flatMap(g => g.items || []);
    const risk = items.filter(r => !r.forecast.unpriced && r.margin <= 0);
    const unknown = items.filter(r => r.forecast.unpriced);
    const problems = result.groups.flatMap(g => g.error ? [g.error] : [])
      .concat(result.other.flatMap(g => g.problems));
    return { ...inspect, ...result, all, items, risk, unknown, problems };
  }
  // 只给出能以原分数严格超过其参考线的同课班次。切换前还要对整份草案试算。
  function backup(db, current, all = schedule(db)) {
    if (!current || !R.isBid(current.policy) || pinned(current, current.policy)) return null;
    const c = db.courses.find(v => v.code === current.code);
    if (!c || c.pick !== sk(current)) return null;
    const t = db.profile.term, price = priced(db), overlaps = E.conflictChecker();
    const eligible = options(c, t).filter(s => sk(s) !== c.pick && swappable(db, current, s));
    if (eligible.length > 0 && (db.history.length * eligible.length > 2500000 ||
        all.length * eligible.length > 100000)) return null;
    const choices = eligible.map(s => price(row(c, s, t))).filter(r => {
      const threshold = F.protectLine(r);
      return E.validPoint(threshold) && threshold < current.points &&
        (!E.validPoint(current.forecastMin) || threshold < current.forecastMin) &&
        !all.some(other => other.code !== c.code && overlaps(other, r));
    });
    const rank = r => r.pref === 'keep' ? 2 : r.pref === 'red' ? 1 : 0;
    return choices.sort((a, b) => rank(b) - rank(a) ||
      Number(E.prepare(a).missingExam) - Number(E.prepare(b).missingExam) ||
      F.target(a) - F.target(b) || a.uid.localeCompare(b.uid))[0] || null;
  }
  function pinned(r, policy) {
    return !policy || r.confirmed || r.pref === 'keep' ||
      (R.isBid(policy) && (E.present(r.lock) || r.reservePool));
  }
  function swappable(db, source, to) {
    const policy = R.effective(db.profile, source.pool);
    if (pinned(source, policy) || to.term !== db.profile.term || to.pref === 'black') return false;
    if (R.effective(db.profile, to.pool)?.name !== policy.name) return false;
    if (R.isBid(policy) && (to.reservePool || E.present(to.lock))) return false;
    if (policy.method === 'rank' && to.order !== source.order) return false;
    return !E.prepare(to).missingTime;
  }
  // 总是从当前资料重新取目标班。避免用预览对象覆盖后来的锁分、平台、教师或志愿。
  function applyEdits(db, edits) {
    const copy = structuredClone(db);
    const updated = new Set();
    const t = db.profile.term;
    for (const { id, r, from } of edits) {
      const c = copy.courses.find(x => x.code === id);
      assert(c && !updated.has(id) && active(c, t) && !closed(c), '原草案已经变更，请重新比较');
      const current = row(c, picked(c), t);
      assert(!from || from === c.pick, '原班次已经变更，请重新比较');
      assert(!pinned(current, R.effective(db.profile, current.pool)), '已锁定、必保、独占或未确定平台，无法自动调整');
      if (!r) {
        assert(!current.must && current.canDelay, '必修或无后续窗口的课程不能自动推迟');
        c.pick = null;
      } else {
        const dest = c.sections.find(s => sk(s) === sk(r));
        assert(r.code === id && dest && sk(dest) !== c.pick && swappable(db, current, dest) &&
          ['teacher', 'time', 'exam', 'pref', 'pool', 'order'].every(k => dest[k] === r[k]),
          '目标班次、时间或平台规则已经改变，请重新比较');
        select(c, dest);
      }
      updated.add(id);
    }
    const next = check(copy);
    const list = schedule(next), clash = E.conflictChecker();
    for (const c of list) if (updated.has(c.code))
      assert(!list.some(d => c !== d && clash(c, d)), '调整后仍有已知时间冲突，请重新比较');
    const result = bids(next, false);
    const error = result.groups.find(x => x.error)?.error ||
      result.other.flatMap(g => g.problems)[0] ||
      (result.missing.length ? '请先确定所有拟选课程的平台' : '');
    assert(!error, error);
    return next;
  }
  function avoid(db) {
    const t = db.profile.term,
      byCode = new Map(db.courses.map((c) => [c.code, c])),
      price = priced(db);
    const list = schedule(db);
    assert(list.length <= 50, '一次最多比较 50 门课，请分批规划');
    const buckets = list.map((r) => {
      const fixed = pinned(r, R.effective(db.profile, r.pool));
      const choices = fixed
        ? [r]
        : options(byCode.get(r.code), t)
            .filter(s => (sk(s) === byCode.get(r.code).pick && s.pref !== 'black') || swappable(db, r, s))
            .map(s => row(byCode.get(r.code), s, t));
      return {
        id: r.id,
        choices: choices
          .filter((c) => !E.prepare(c).missingTime || c.uid === r.uid)
          .map((c) => ({ ...c, min: price(c).forecast.central })),
      };
    });
    const result = E.arrange(buckets);
    return {
      ...result,
      edits: result.rows?.filter((r) => byCode.get(r.code).pick !== sk(r) && !r.confirmed) || [],
    };
  }

  function progress(db) {
    const status = Object.create(null),
      plans = Object.create(null);
    for (const c of db.courses) {
      status[c.code] = c.status === 'assigned' ? 'taking' : c.status;
      plans[c.code] = !!c.pick;
    }
    const list = db.courses.map((c) => ({ ...c, id: c.code })),
      goals = new Map(db.profile.groups.map((g) => [g.name, g.goal]));
    const groups = [...new Set([...goals.keys(), ...list.map((c) => c.group)])].map((id) => ({
      id,
      need: goals.get(id),
    }));
    const goal = db.profile.goal,
      stats = E.progress(list, status, plans, groups);
    const graded = list.filter((c) => ['done', 'failed'].includes(c.status) && c.gp !== null && c.credit > 0);
    const gpa = graded.length
      ? E.round(E.sum(graded, (c) => c.gp * c.credit) / E.sum(graded, (c) => c.credit))
      : null;
    return {
      ...stats,
      goal,
      remain: goal === null ? null : E.round(Math.max(0, goal - stats.done)),
      gpa,
      graded: graded.length,
      missing: list.filter((c) => c.type === '必修' && !closed(c)),
    };
  }
  // 候选数较多时只展示需补学分，避免枚举所有组合。规划量以百分之一学分计。
  function subset(items, amount, cap) {
    if (amount <= 0 || cap <= 0 || items.length > 180) return [];
    const target = Math.round(amount * 100),
      limit = Math.round(cap * 100);
    const dp = new Map([[0, { value: 0, last: null }]]);
    for (const { c, score } of items) {
      const w = Math.round(c.credit * 100);
      if (!w || w > limit) continue;
      for (const [x, v] of [...dp].reverse()) {
        const next = x + w;
        if (next > limit) continue;
        const value = v.value + score;
        if (!dp.has(next) || value > dp.get(next).value) dp.set(next, { value, last: { c, prev: v.last } });
      }
    }
    const diff = (x) => (x >= target ? x - target : limit + target - x);
    let best = 0;
    for (const x of dp.keys()) if (diff(x) < diff(best)) best = x;
    const list = [];
    for (let n = dp.get(best).last; n; n = n.prev) list.push(n.c);
    return list.reverse();
  }
  function suggest(db) {
    const p = db.profile,
      t = p.term,
      s = progress(db),
      available = db.courses.filter((c) => !closed(c) && !c.pick && c.status !== 'omit' && visible(c, t));
    const urgency = (c) => (c.terms.length && !c.terms.some((v) => v > t) ? 5 : 0);
    const verified = (c) => options(c, t).length || c.terms.includes(t);
    const must = available
      .filter((c) => c.type === '必修' && verified(c))
      .sort((a, b) => urgency(b) - urgency(a));
    let room = E.round((p.limit ?? 80) - E.sum(schedule(db), (r) => r.credit) - E.sum(must, (c) => c.credit));
    const extra = [];
    for (const g of s.groups) {
      if (!g.after) continue;
      const need = E.round(
        g.after -
          E.sum(
            must.filter((c) => c.group === g.id),
            (c) => c.credit
          )
      );
      const menu = available
        .filter(
          (c) =>
            c.group === g.id &&
            ['选修', '限选'].includes(c.type) &&
            verified(c) &&
            c.credit > 0 &&
            (!options(c, t).length || options(c, t).some((x) => x.pref !== 'black'))
        )
        .map((c) => ({
          c,
          score: (c.type === '限选' ? 4 : 0) + urgency(c) + (options(c, t).length ? 1 : 0) - 2,
        }));
      const recommended = subset(menu, need, room);
      extra.push(...recommended);
      room = E.round(room - E.sum(recommended, (c) => c.credit));
    }
    return { must, extra, room };
  }
  function addSection(c, s, choose = false) {
    const k = sk(s),
      i = c.sections.findIndex((a) => sk(a) === k);
    if (i >= 0) c.sections[i] = s;
    else c.sections.push(s);
    if (choose) select(c, s);
  }
  return {
    STATUS,
    PREF,
    TYPES,
    MODES,
    assert,
    txt,
    number,
    array,
    codeKey,
    profile,
    empty,
    course,
    section,
    historical,
    check,
    hk,
    sk,
    picked,
    closed,
    options,
    active,
    visible,
    select,
    row,
    schedule,
    priced,
    bids,
    review,
    backup,
    avoid,
    applyEdits,
    progress,
    subset,
    suggest,
    addSection,
  };
})();
if (typeof module !== 'undefined') module.exports = Model;
