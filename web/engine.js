/* 纯函数内核。分值为整数。学期、课程与教师匹配在 UI 外先校验，避免混用年份。 */
const Engine = (() => {
  'use strict';
  const present = (x) => x !== null && x !== undefined && String(x).trim() !== '';
  const validPoint = (x) => typeof x === 'number' ? Number.isInteger(x) && x >= 0 && x <= 1000000 : typeof x === 'string' && /^\d{1,7}$/.test(x) && +x <= 1000000;
  const sum = (a, f = (x) => x) => a.reduce((s, x) => s + Number(f(x) || 0), 0);
  const round = (x) => Math.round(x * 100) / 100;
  const clamp = (a, b, n) => Math.min(b, Math.max(a, n));
  const termLabel = (t) =>
    [
      '',
      '大一上',
      '大一下',
      '大二上',
      '大二下',
      '大三上',
      '大三下',
      '大四上',
      '大四下',
      '大五上',
      '大五下',
      '大六上',
      '大六下',
    ][t] || '跨学期';
  const termNo = (t, start) => {
    let y = Number(start) + Math.floor((t - 1) / 2);
    return y + '-' + (y + 1) + '-' + (t % 2 ? 1 : 2);
  };
  const normalized = (x) =>
    String(x || '')
      .normalize('NFKC')
      .replace(/[\s·]/g, '')
      .replace(/Ⅱ/g, 'II')
      .toUpperCase();
  const teacherKey = (x) =>
    normalized(String(x || '').replace(/[\r\n]+/g, '/'))
      .split(/[,、;\/\r\n]/)
      .filter(Boolean)
      .sort()
      .join('/');
  const courseKey = (x) => normalized(x).replace(/\.[A-Z0-9]{1,5}$/, '');
  function weeks(raw) {
    let s = String(raw || '')
      .normalize('NFKC')
      .replace(/[第周\s\[\]【】()]/g, '')
      .replace(/[、，]/g, ',')
      .replace(/[至~—–－]/g, '-');
    if (!s) s = '1-24';
    let bits = 0;
    for (let range of s.split(',')) {
      const odd = range.includes('单'),
        even = range.includes('双');
      if (odd && even) return null;
      range = range.replace(/[单双]/g, '') || '1-24';
      if (!/^\d{1,2}(-\d{1,2})?$/.test(range)) return null;
      let [a, b = a] = range.split('-').map(Number);
      if (a < 1 || b < a || b > 30) return null;
      for (let i = a; i <= b; i++) if ((!odd || i % 2) && (!even || !(i % 2))) bits |= 1 << (i - 1);
    }
    return bits || null;
  }
  // 只在第二个星期标记前拆行。周次可以在节次之前或之后，不能把前置周次切掉。
  function timeSegments(source) {
    const out = [];
    for (let line of source.split(/[;\n]+/)) {
      line = line.trim();
      if (!line) continue;
      const days = [...line.matchAll(/周[一二三四五六日天1-7](?=\s*第?\s*\d)/g)];
      let start = 0;
      const prefix = days[0] && line.slice(0, days[0].index).trim();
      if (prefix && !weeks(prefix)) {
        out.push(prefix);
        start = days[0].index;
      }
      for (let j = 1; j < days.length; j++) {
        let end = days[j].index;
        if (prefix && start <= days[j - 1].index) {
          const k = line.lastIndexOf('节', end);
          if (k >= days[j - 1].index && weeks(line.slice(k + 1, end).trim())) end = k + 1;
        }
        out.push(line.slice(start, end).trim().replace(/[,、]$/, ''));
        start = end;
      }
      out.push(line.slice(start).trim());
    }
    return out;
  }
  function slots(raw) {
    const slots = [],
      invalid = [];
    const lines = timeSegments(String(raw || '')
      .normalize('NFKC')
      .replace(/\r/g, '')
      .replace(/星期|礼拜/g, '周')
      .replace(/[~—–－至]/g, '-'));
    for (let line of lines) {
      let m = line.match(
        /^(.*?)(?:周)([一二三四五六日天1-7])\s*第?\s*(\d{1,2})(?:\s*[-,]\s*(\d{1,2}))?\s*节?\s*(.*)$/
      );
      if (!m) {
        invalid.push(line);
        continue;
      }
      let day = Number(m[2]) || ' 一二三四五六日'.indexOf(m[2].replace('天', '日')),
        a = +m[3],
        b = Number(m[4] || a);
      let expression = (m[1] + m[5]).trim().replace(/^[:,]/, '');
      let mask = weeks(expression);
      if (!mask || a < 1 || a > b || b > 14) {
        invalid.push(line);
        continue;
      }
      slots.push({
        day,
        a,
        b,
        mask,
        range: expression || '周次未填',
        unsure: !expression || /^[单双]周?$/.test(expression),
      });
    }
    return { slots, invalid };
  }
  function exam(raw) {
    let s = String(raw || '')
      .trim()
      .normalize('NFKC')
      .replace(/年|月/g, '-')
      .replace(/日/g, '')
      .replace(/[~—–至]/g, '-')
      .replaceAll('/', '-');
    if (!s || /^(无|无考试|免考|考查|不考试)$/.test(s)) return null;
    const school = s.match(
      /^(\d{4}-\d{1,2}-\d{1,2})\s+第\d+周\s*星期[一二三四五六日天]\s*\((\d{4}-\d{1,2}-\d{1,2})\)\s*(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})$/
    );
    if (school) {
      if (school[1] !== school[2]) return { unknown: true, raw: s };
      s = school[1] + ' ' + school[3];
    }
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) return { unknown: true, raw: s };
    const [y, mo, d, h, a, k, b] = m.slice(1).map(Number),
      date = new Date(Date.UTC(y, mo - 1, d));
    if (
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== mo - 1 ||
      date.getUTCDate() !== d ||
      h > 23 ||
      k > 23 ||
      a > 59 ||
      b > 59 ||
      h * 60 + a >= k * 60 + b
    )
      return { unknown: true, raw: s };
    return { date: y + '-' + mo + '-' + d, a: h * 60 + a, b: k * 60 + b };
  }
  function prepare(c) {
    if (c._parsed) return c;
    let p = /^(无|无固定时间|无课时)$/.test(c.time || '') ? { slots: [], invalid: [] } : slots(c.time),
      e = exam(c.exam);
    return {
      ...c,
      _parsed: true,
      slots: p.slots,
      invalid: p.invalid,
      ex: e,
      missingTime:
        (!p.slots.length && !/^(无|无固定时间|无课时)$/.test(c.time || '')) ||
        p.slots.some((x) => x.unsure) ||
        !!p.invalid.length,
      missingExam: !present(c.exam) || !!e?.unknown,
    };
  }
  function conflict(a, b) {
    if (a.t && b.t && a.t !== b.t) return [];
    a = prepare(a);
    b = prepare(b);
    let out = [];
    for (let x of a.slots)
      for (let y of b.slots) {
        const mask = x.mask & y.mask;
        if (x.day === y.day && Math.max(x.a, y.a) <= Math.min(x.b, y.b) && mask) {
          const w = 1 + Math.log2(mask & -mask);
          out.push({
            kind: '上课',
            label:
              '周' +
              ' 一二三四五六日'[x.day] +
              '第' +
              Math.max(x.a, y.a) +
              '节起 · 第' +
              w +
              '周' +
              (x.unsure || y.unsure ? '（周次待核）' : ''),
          });
        }
      }
    let x = a.ex,
      y = b.ex;
    if (
      x &&
      y &&
      ((x.unknown && y.unknown && x.raw === y.raw && !/待定|待排|未定|暂无|待通知/.test(x.raw)) ||
        (!x.unknown && !y.unknown && x.date === y.date && x.a < y.b && y.a < x.b))
    )
      out.push({ kind: '考试', label: x.date || x.raw });
    return out;
  }
  // 一轮排班内只解析一次周次和考试时间。同一对班次只判断一次，下一次刷新不复用旧结果。
  function conflictChecker() {
    const parsed = new WeakMap(),
      pairs = new WeakMap();
    const normalize = (r) => {
      if (!parsed.has(r)) parsed.set(r, prepare(r));
      return parsed.get(r);
    };
    return (a, b) => {
      let memo = pairs.get(a);
      if (!memo) {
        memo = new WeakMap();
        pairs.set(a, memo);
      }
      if (!memo.has(b)) memo.set(b, conflict(normalize(a), normalize(b)).length > 0);
      return memo.get(b);
    };
  }
  function inspect(rows, limit = Infinity) {
    const items = rows.map(prepare),
      scheduled = items.filter((r) => r.slots.length || r.ex),
      collisions = [];
    // 碰到异常大表时只保存前 200 个冲突，避免无界内存占用。
    let capped = false;
    check: for (let i = 0; i < scheduled.length; i++)
      for (let j = 0; j < i; j++)
        for (const p of conflict(scheduled[j], scheduled[i])) {
          if (collisions.length >= 200) {
            capped = true;
            break check;
          }
          collisions.push({ ...p, left: scheduled[j].name, right: scheduled[i].name });
        }
    return {
      collisions,
      capped,
      unknownTime: items.filter((c) => c.missingTime),
      unknownExam: items.filter((c) => c.missingExam),
      credit: round(sum(rows, (c) => c.credit)),
      missingCredit: rows.filter((c) => !present(c.credit)),
      over: round(sum(rows, (c) => c.credit)) > limit,
    };
  }
  // 学分按代码去重。修读中与拟选不算作已获，互选组和子模块分别判定。
  function progress(rows, status = {}, plans = {}, groups = []) {
    const tally = (items) => {
      let done = 0,
        now = 0,
        draft = 0,
        unknown = 0,
        seen = new Set();
      for (const c of items) {
        const key = c.equivalent || c.code || c.id;
        if (seen.has(key)) continue;
        const s = status[c.id],
          v = Number(c.credit) || 0;
        if (s === 'done') done += v;
        else if (s === 'taking') now += v;
        else if (plans[c.id]) draft += v;
        else continue;
        if (!present(c.credit)) unknown++;
        seen.add(key);
      }
      return { done: round(done), now: round(now), draft: round(draft), unknown };
    };
    const sort = rows.slice().sort((a, b) => rank(a) - rank(b));
    function rank(x) {
      return status[x.id] === 'done' ? 0 : status[x.id] === 'taking' ? 1 : plans[x.id] ? 2 : 3;
    }
    return {
      ...tally(sort),
      groups: groups.map((g) => {
        const list = sort.filter((c) =>
          g.ids ? g.ids.includes(c.id) : g.groups ? g.groups.includes(c.group) : g.id === c.group
        );
        const r = tally(list),
          need = present(g.need) ? +g.need : null;
        return {
          ...g,
          ...r,
          remain: need === null ? null : round(Math.max(0, need - r.done)),
          after: need === null ? null : round(Math.max(0, need - r.done - r.now - r.draft)),
          list,
        };
      }),
    };
  }
  // 一年样本不构成概率估计。用多个压力情景下的“过线覆盖” + 最坏尾部缺口惩罚来比较方案。
  // 词典序先保护指定教师，再按必修严格跨线门数和达线门数排序。未知线不记作 0。
  // 第三、四目标保护所有有历史记录的班次；最后叠加学分、限选窗口、红黑榜与情景收益。
  function priority(c) {
    return (
      (c.must ? 2.25 : c.urgent ? 1.85 : 1) *
      (1 + Math.min(Number(c.credit) || 0, 6) * 0.05) *
      (c.pref === 'keep' ? 2.2 : c.pref === 'red' ? 1.33 : c.pref === 'black' ? 0.72 : 1)
    );
  }
  // 只有数值分档参与缓存。不会留存姓名、课程、选项或历史表。
  const bandCache = new Map();
  const shifts = [-2, 0, 1, 3, 6, 12];
  const mixFor = {
    strict: [0.05, 0.17, 0.23, 0.25, 0.2, 0.1],
    edge: [0.15, 0.54, 0.19, 0.08, 0.03, 0.01],
    balanced: [0.1, 0.34, 0.24, 0.18, 0.1, 0.04],
  };
  function thresholdModel(m, cap, mode) {
    const style = mode === 'strict' ? 1 : mode === 'edge' ? 2 : 0;
    const key = (+m * 1000001 + cap) * 3 + style;
    const entry = bandCache.get(key);
    if (entry) return entry;
    const scale = Math.max(1, Math.sqrt(m+1)/3);
    const mix = mixFor[style === 1 ? 'strict' : style === 2 ? 'edge' : 'balanced'];
    const cuts = shifts.map(d => clamp(0,cap,m+Math.round(d*scale)));
    const target = Math.min(cap,m+Math.round(6*scale)+1);
    const denom = Math.max(1,m+6*scale+1);
    const factor = style === 1 ? 1.15 : 0.48, bonus = 0.024*(1+Math.sqrt(m)*0.48);
    const fn = x => {
      let v = 0;
      for (let i=0; i<6 && x>cuts[i]; i++) v+=mix[i];
      const tail = Math.max(0,target-x)/denom;
      return 4*v-factor*tail+bonus*Math.log1p(x);
    };
    if (bandCache.size >= 2048) bandCache.clear();
    bandCache.set(key,fn);
    return fn;
  }
  const softFloor = [13,18,23].map(u=>Float64Array.from({length:257},(_,x)=>
    3.9*(1-Math.exp(-Math.min(x,u)/6))+0.025*Math.log1p(x)));
  function unknownValue(x,mode) {
    const index = mode === 'edge' ? 0 : mode === 'strict' ? 2 : 1;
    if (x>=0 && x<=256 && Number.isInteger(x)) return softFloor[index][x];
    const u=(index*5)+13;
    return 3.9*(1-Math.exp(-Math.min(x,u)/6))+0.025*Math.log1p(x);
  }
  function scoreRow(r,mode) {
    if (typeof r.utilityAt === 'function') return x=>r.utilityAt(x);
    if (r.utilities || r.prior?.length) return x=>value(r,x,mode);
    const p=priority(r);
    if (!validPoint(r.min)) return x=>p*unknownValue(x,mode);
    const fn=thresholdModel(+r.min,+(r.policy?.budget ?? 100),mode);
    return x=>p*fn(x);
  }
  function value(c, x, mode = 'balanced') {
    if (typeof c.utilityAt === 'function') return c.utilityAt(x);
    if (Number.isFinite(c.utilities?.[x])) return c.utilities[x];
    const p = priority(c),
      m = c.min;
    // 未明确班次时，对全部历史普通班做均值和上四分位的混合压力测试。
    // 教师已变更时不套用课程分布，未知档采用有界、平滑的预留函数。
    if (!validPoint(m)) {
      if (c.prior?.length) {
        let lines = c.prior
          .filter(validPoint)
          .map(Number)
          .sort((a, b) => a - b);
        if (lines.length) {
          const known = (n) => value({ ...c, min: n, prior: undefined }, x, mode);
          const mix = mode === 'strict' ? 0.55 : mode === 'edge' ? 0.15 : 0.35;
          return (
            ((1 - mix) * sum(lines, known)) / lines.length +
            mix * known(lines[Math.floor(0.75 * lines.length)])
          );
        }
      }
      // 未知课不应无限吃掉余分，在 20~30 分以后与已知课使用同量级的边际效用。
      return p * unknownValue(x,mode);
    }
    return p * thresholdModel(+m,+(c.policy?.budget ?? 100),mode)(x);
  }
  // 每一步和最终不同花费之间使用同一目标。平局才优先使用较多预算。
  function better(h, i, j, rare, k, v, other) {
    if (!other) return true;
    if (h !== other.h) return h > other.h;
    if (i !== other.i) return i > other.i;
    if (j !== other.j) return j > other.j;
    if (rare !== other.rare) return rare > other.rare;
    if (k !== other.k) return k > other.k;
    return v > other.v + 1e-10;
  }
  function pressure(rows, budget = 100) {
    // 对各个上浮情景做确定性的门数上界计算，未知课程保留最低预算，不虚报命中。
    const known = rows.filter((r) => validPoint(r.min)),
      unknown = rows.length - known.length;
    const floor = r => present(r.lock) ? +r.lock : r.policy?.floor ?? 1;
    const reserved = sum(rows, floor);
    return [1, 3, 5].map((k) => {
      const deltas = known.map(r => {
        const step = r.policy?.step ?? 1;
        const target = Math.ceil((+r.min + k) / step) * step;
        const x = floor(r);
        const cap = present(r.lock) ? x : Math.min(budget, r.policy?.cap ?? budget,
          r.policy?.full ? budget : r.maxBid ?? budget);
        return { target, x, cap };
      });
      const unavailable = deltas.filter(z => z.target > z.cap);
      const extra = deltas
        .filter(z => z.target <= z.cap && z.target > z.x)
        .map((z) => z.target - z.x)
        .sort((a, b) => a - b);
      let room = budget - reserved,
        possible = reserved <= budget ? deltas.filter((z) => z.x >= z.target).length : 0;
      for (const diff of extra)
        if (room >= diff) {
          room -= diff;
          possible++;
        }
      const cost = reserved + sum(extra);
      const protectedCount = rows.filter(
        (r) => validPoint(r.min) && validPoint(r.points) && r.points >= +r.min + k
      ).length;
      return {
        k,
        known: known.length,
        unknown,
        possible,
        protectedCount,
        cost,
        blocked: unavailable.length,
        gap: Math.max(0, cost - budget),
      };
    });
  }
  // 等步长的预算可以按份比较。优先级合并为一个精确整数，浮点收益仅在优先级相同后比较。
  // 最多 100 行，四个类别分别按可变课程数加一进位。必修和普通最后窗口互斥。
  // 最大值小于 (101 * 51 * 51 * 101) ** 2，低于 Number.MAX_SAFE_INTEGER。
  function uniformAllocation(rows, ranges, size, unit, full, mode) {
    const counts = { free: 1, must: 1, urgent: 1 };
    let remaining = 0;
    ranges.forEach(({ low, high }, i) => {
      if (low === high) return;
      remaining += (high-low)/unit;
      counts.free++;
      if (rows[i].must) counts.must++;
      else if (rows[i].urgentBid) counts.urgent++;
    });
    const stride = size + 1, { free, must, urgent } = counts;
    const rWeight = free * free, mWeight = rWeight * urgent * urgent, pWeight = mWeight * must * must;
    let rank = new Float64Array(stride), next = new Float64Array(stride);
    let val = new Float64Array(stride), gain = new Float64Array(stride);
    const trail = new Uint32Array(stride * rows.length);
    let from = 0, to = 0;
    for (let i = 0; i < rows.length; i++) {
      const { low, high } = ranges[i];
      if (high === low) continue;
      const r = rows[i], width = (high-low)/unit, base = i*stride;
      const cut = validPoint(r.min) ? +r.min : Infinity;
      const evaluate=scoreRow(r,mode);
      const p = r.protected ? pWeight : 0, m = r.must ? mWeight : 0;
      const h = r.urgentBid && !r.must ? rWeight : 0;
      const tie = 1+p+m+h, won = tie + free + p*free + m*must + h*urgent;
      remaining -= width;
      // 未要求花完时保留所有可达总额，收益曲线也允许不单调。
      const start = full ? Math.max(0, size-remaining) : 0, end = Math.min(size, to+width);
      next.fill(-1, start, end+1);
      for (let d = Math.max(0,start-to); d <= Math.min(width,end-from); d++) {
        const x = low + unit*d, score = evaluate(x);
        const code = x > cut ? won : x === cut ? tie : 0;
        const limit = Math.min(to,end-d);
        for (let k = Math.max(from,start-d); k <= limit; k++) {
          const at = k+d, candidate = rank[k]+code;
          if (candidate < next[at]) continue;
          const reward = val[k] + score;
          if (candidate === next[at] && reward <= gain[at]+1e-10) continue;
          next[at] = candidate;
          gain[at] = reward;
          trail[base+at] = d;
        }
      }
      [next,rank] = [rank,next];
      [gain,val] = [val,gain];
      from = start;
      to = end;
    }
    let target = size;
    if (!full) for (let n = size-1; n >= 0; n--)
      if (rank[n] > rank[target] || (rank[n] === rank[target] && val[n] > val[target]+1e-10))
        target = n;
    const points = new Array(rows.length);
    for (let i = rows.length-1; i >= 0; i--) {
      const added = trail[i*stride+target];
      points[i] = ranges[i].low + added*unit;
      target -= added;
    }
    return points;
  }
  // 以实际步长为单位，先扣除每门下限和锁分，再比较可行的余量组合。
  function allocate(rows, budget = 100, mode = 'balanced') {
    if (!Number.isInteger(budget) || budget < 0 || budget > 1000000)
      return { error: '预算应为不超过一百万的非负整数' };
    if (!rows.length) return { items: [], used: 0, left: budget, score: 0, strict: 0, ties: 0 };
    const full = rows.some((r) => r.policy?.full);
    const ranges = [];
    for (const r of rows) {
      const step = r.policy?.step ?? 1,
        hard = r.policy?.cap ?? budget;
      const lock = present(r.lock),
        floor = r.policy?.floor ?? 1;
      if (!Number.isInteger(step) || step < 1 || !Number.isInteger(floor) || floor < 0 || floor > hard)
        return { error: '单课投分上下限不相符' };
      if (
        lock &&
        (!validPoint(r.lock) ||
          +r.lock > hard ||
          +r.lock % step ||
          (+r.lock < floor && !(+r.lock === 0 && (!r.policy || r.policy.legacy))))
      )
        return { error: (r.name || '该课程') + ' 的锁分不符合本平台的最低分、上限或步长' };
      if (present(r.min) && !validPoint(r.min)) return { error: '最低权重格式无效' };
      const low = lock ? +r.lock : Math.max(floor, r.floorBid ?? 0),
        top = full ? hard : Math.min(hard, validPoint(r.maxBid) ? +r.maxBid : hard);
      const high = lock ? +r.lock : Math.max(low, Math.floor(top / step) * step);
      if (!Number.isInteger(low) || low % step || low > hard)
        return { error: '预留分数与平台上限或步长不相容' };
      ranges.push({ low, high, step });
    }
    const required = sum(ranges, (x) => x.low),
      maxTotal = sum(ranges, (x) => x.high);
    if (required > budget)
      return {
        error: '锁分与各门最低分合计需要 ' + required + ' 分，超出预算 ' + (required - budget) + ' 分',
      };
    if (full && maxTotal < budget)
      return { error: '要求用完预算，但受锁分和单课上限限制，最多能投 ' + maxTotal + ' 分' };
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const unit = ranges.filter((x) => x.high > x.low).reduce((n, r) => gcd(n, r.step), 0) || 1;
    const room = budget - required;
    if (full && room % unit) return { error: '锁分后剩余分数与投分步长不相容，无法恰好用完' };
    const size = Math.floor(Math.min(room, maxTotal - required) / unit);
    const work = (size + 1) * sum(ranges, (r) => 1 + Math.min(room, r.high - r.low) / r.step);
    let approximate = false,
      points = [],
      score = 0;
    if (!size || maxTotal <= budget) {
      points = ranges.map((x) => (maxTotal <= budget ? x.high : x.low));
    } else if (rows.length <= 100 && work <= 4500000 && rows.length * (size + 1) <= 250000 &&
        ranges.every(r => r.high === r.low || r.step === unit)) {
      points = uniformAllocation(rows, ranges, size, unit, full, mode);
    } else if (work <= 4500000 && rows.length * (size + 1) <= 250000) {
      let dp = [{ h: 0, i: 0, j: 0, rare: 0, k: 0, v: 0, prev: null, x: 0 }];
      for (const [idx, r] of rows.entries()) {
        const next = Array(size + 1),
          known = validPoint(r.min),
          { low, high, step } = ranges[idx];
        for (let x = low; x <= high && x - low <= room; x += step) {
          const delta = (x - low) / unit,
            gain = value(r, x, mode);
          const all = known ? (x > +r.min ? rows.length + 2 : x === +r.min ? 1 : 0) : 0;
          const strict = +((r.must && known && x > +r.min) || false),
            cover = +((r.must && known && x >= +r.min) || false);
          for (let k = 0; k + delta <= size; k++) {
            const d = dp[k];
            if (!d) continue;
            const i = d.i + strict,
              j = d.j + cover,
              v = d.v + gain;
            const h = d.h + (r.protected ? all : 0),
              rare = d.rare + (r.urgentBid && !r.must ? all : 0),
              best = next[k + delta];
            if (better(h, i, j, rare, d.k + all, v, best))
              next[k + delta] = { h, i, j, rare, k: d.k + all, v, prev: d, x };
          }
        }
        dp = next;
      }
      let used = size;
      if (!full) {
        for (let n = size - 1; n >= 0; n--) {
          const d = dp[n];
          if (d && better(d.h, d.i, d.j, d.rare, d.k, d.v, dp[used])) used = n;
        }
      }
      if (!dp[used] || (full && used * unit !== room)) return { error: '锁分、步长和上限无法组合成指定总分' };
      let ptr = dp[used];
      score = ptr.v;
      for (let i = rows.length - 1; i >= 0; i--) {
        points[i] = ptr.x;
        ptr = ptr.prev;
      }
    } else {
      // 大额预算或复杂混合步长时避免分配巨型二维数组，先保护关键目标，再按余量填充。
      approximate = true;
      points = ranges.map((x) => x.low);
      let spare = room;
      const priorityOrder = rows
        .map((r, i) => {
          const { low, high, step } = ranges[i];
          const target = validPoint(r.min)
            ? Math.ceil((+r.min + (r.policy?.margin ?? 1)) / step) * step
            : low;
          return {
            i,
            target: clamp(low, high, target),
            rank: (r.protected ? 8 : 0) + (r.must ? 4 : r.urgentBid ? 2 : 0),
            weight: priority(r),
          };
        })
        .sort((a, b) => b.rank - a.rank || a.target - b.target || b.weight - a.weight);
      function topUp(i, target) {
        const range = ranges[i],
          add =
            Math.floor(Math.min(spare, Math.max(0, Math.min(range.high, target) - points[i])) / range.step) *
            range.step;
        points[i] += add;
        spare -= add;
      }
      for (const x of priorityOrder) topUp(x.i, x.target);
      const rest = priorityOrder.slice().sort((a, b) => b.weight - a.weight);
      for (const [j, x] of rest.entries()) topUp(x.i, points[x.i] + Math.ceil(spare / (rest.length - j)));
      for (const x of rest) topUp(x.i, ranges[x.i].high);
      if (full && spare) {
        // 重新从合法下限开始做有界可达性检查，不用近似分配伪造“已用完”。
        const count = ranges.length;
        if (size * count > 3000000)
          return { error: '混合步长的组合过多，当前近似方案无法用完预算。请缩小范围或手动锁分' };
        let reachable = new Uint8Array(size + 1);
        reachable[0] = 1;
        const trail = [];
        for (const { low, high, step } of ranges) {
          const last = new Int32Array(size + 1).fill(-1),
            stride = step / unit;
          const next = new Uint8Array(size + 1);
          for (let j = 0; j <= size; j++) {
            let prev = reachable[j] ? j : j >= stride ? last[j - stride] : -1;
            if (prev >= 0 && (j - prev) * unit <= high - low) {
              last[j] = prev;
              next[j] = 1;
            }
          }
          reachable = next;
          trail.push(last);
        }
        if (!reachable[size]) return { error: '当前锁分和步长无法凑齐总预算' };
        let at = size;
        for (let i = count - 1; i >= 0; i--) {
          const t = trail[i][at];
          points[i] = ranges[i].low + (at - t) * unit;
          at = t;
        }
      }
    }
    const used = sum(points);
    if (
      used > budget ||
      (full && used !== budget) ||
      points.some(
        (x, i) => !Number.isInteger(x) || x < ranges[i].low || x > ranges[i].high || x % ranges[i].step
      )
    )
      return { error: '未找到满足全部硬性约束的分配，请检查平台规则' };
    const items = rows.map((r, i) => {
      const x = points[i],
        m = validPoint(r.min) ? +r.min : null,
        { step, low, high } = ranges[i];
      return {
        ...r,
        points: x,
        delta: m === null ? null : x - m,
        loss: x > low ? value(r, x, mode) - value(r, x - step, mode) : null,
        gain: x < high ? value(r, x + step, mode) - value(r, x, mode) : null,
      };
    });
    score = sum(items, (item) => value(item, item.points, mode));
    const beats = items.filter((x) => x.delta !== null && x.delta > 0),
      ties = items.filter((x) => x.delta === 0);
    return {
      items,
      used,
      left: budget - used,
      score,
      approximate,
      strict: beats.filter((x) => x.must).length,
      ties: ties.filter((x) => x.must).length,
      allStrict: beats.length,
      allCovered: beats.length + ties.length,
      required,
      ref: sum(rows, (r) => (validPoint(r.min) ? +r.min + 1 : 1)),
    };
  }
  function solve(rows, mode = 'balanced', split = false, budget = 100) {
    const pools = split ? [...new Set(rows.map((c) => c.pool || 'A'))] : ['合计'];
    return pools
      .map((k) => ({
        pool: k,
        ...allocate(
          rows.filter((c) => !split || (c.pool || 'A') === k),
          budget,
          mode
        ),
      }))
      .filter((r) => r.error || r.items.length);
  }
  // 给定实际教学班，按约束数排序并做有上界的分支定界。只调整未锁定的班，不删课程。
  function arrange(groups, limit = 80000) {
    const options = groups
      .map((g) => ({
        id: g.id,
        choices: g.choices
          .map((c) => {
            let row = prepare(c);
            let score =
              (row.pref === 'keep' ? 100 : row.pref === 'red' ? 32 : row.pref === 'black' ? -65 : 0) -
              (validPoint(row.min) ? Math.min(40, +row.min) : 8) -
              (row.missingTime ? 16 : 0) -
              (row.missingExam ? 2 : 0);
            return { ...row, _score: score };
          })
          .sort((a, b) => b._score - a._score),
      }))
      .sort((a, b) => a.choices.length - b.choices.length);
    if (!options.length || options.some((g) => !g.choices.length)) return { error: '至少一门课还缺教学班' };
    const suffix = Array(options.length + 1).fill(0);
    for (let k = options.length - 1; k >= 0; k--) suffix[k] = suffix[k + 1] + options[k].choices[0]._score;
    const overlaps = conflictChecker();
    let best = null,
      nodes = 0,
      cut = false,
      stack = [];
    function visit(k, v) {
      if (++nodes > limit) {
        cut = true;
        return;
      }
      if (best && v + suffix[k] <= best.score) return;
      if (k === options.length) {
        best = { score: v, rows: stack.slice() };
        return;
      }
      for (const row of options[k].choices) {
        if (cut) break;
        if (!stack.some((r) => overlaps(r, row))) {
          stack.push(row);
          visit(k + 1, v + row._score);
          stack.pop();
        }
      }
    }
    visit(0, 0);
    return best
      ? { ...best, nodes, cut }
      : { error: cut ? '达到搜索上限，请缩小候选班范围' : '当前教学班组合存在冲突，未改动草案', nodes, cut };
  }
  return {
    present,
    validPoint,
    sum,
    round,
    clamp,
    termLabel,
    termNo,
    normalized,
    teacherKey,
    courseKey,
    weeks,
    slots,
    exam,
    prepare,
    conflict,
    conflictChecker,
    inspect,
    progress,
    priority,
    value,
    pressure,
    allocate,
    solve,
    arrange,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
