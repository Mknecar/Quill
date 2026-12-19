/* 学校与平台配置。与上个版本的 ABC/合计两种资料兼容，备份不包含授权。 */
const Rules = (() => {
  'use strict';
  const METHODS = {
    points: '按权重投分',
    first: '先到先得',
    lottery: '随机抽签',
    rank: '志愿排序',
    manual: '自定义说明',
  };
  const STEPS = {
    first: '按开选时间到官网依次提交，名额以当时显示为准。',
    lottery: '请在截止前报名。顺序仅供核对，抽签结果由学校决定。',
    rank: '按意愿顺序填写志愿，先检查限报门数和冲突。',
    manual: '按本平台的补充规则操作，未设定的条件请以教务通知为准。',
  };
  const MAX = 1000000,
    MAX_PLATFORMS = 64;
  const DEFAULT_URL = 'https://eams.uestc.edu.cn/eams/';
  function ensure(ok, msg) {
    if (!ok) throw new Error(msg);
  }
  function clean(value, length = 36) {
    ensure(value == null || ['string', 'number'].includes(typeof value), '文字格式无效');
    const s = String(value ?? '')
      .normalize('NFKC')
      .trim();
    ensure(
      !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s) && s.length <= length,
      '文字含控制符或超过 ' + length + ' 个字符'
    );
    return s;
  }
  function integer(value, lo, hi, label) {
    const s = clean(value, 18);
    ensure(/^\d+$/.test(s) && +s >= lo && +s <= hi, label + '需为 ' + lo + ' 到 ' + hi + ' 的整数');
    return +s;
  }
  const empty = (x) => x == null || String(x).trim() === '';
  const optional = (v, lo, hi, label) => (empty(v) ? null : integer(v, lo, hi, label));
  function poolName(i) {
    return i < 26 ? String.fromCharCode(65 + i) : 'P' + (i + 1);
  }
  function poolText(v) {
    const s = clean(v, 40);
    if (!s) return '';
    const m = s.match(/^([a-z])\s*(?:平台)?$/i);
    return m ? m[1].toUpperCase() : s;
  }
  function key(v) {
    return poolText(v).replace(/\s+/g, '').toLowerCase();
  }
  function blank(i = 0, method = 'points', budget = 100) {
    return {
      name: poolName(i),
      method,
      budget,
      min: 1,
      max: null,
      step: 1,
      limit: null,
      credits: null,
      margin: 1,
      note: '',
      full: false,
    };
  }
  function preset(method = 'abc', n = 1, budget = 100) {
    if (method === 'abc') n = 3;
    const points = method === 'abc' || method === 'shared' ? 'points' : method;
    return {
      shared: method === 'shared',
      total: budget,
      full: false,
      platforms: Array.from({ length: n }, (_, i) => blank(i, points, budget)),
    };
  }
  function validate(raw) {
    ensure(
      raw &&
        Array.isArray(raw.platforms) &&
        raw.platforms.length > 0 &&
        raw.platforms.length <= MAX_PLATFORMS,
      '平台数量应为 1 至 ' + MAX_PLATFORMS
    );
    const shared = raw.shared === true,
      total = integer(raw.total ?? 100, 1, MAX, '共用总分');
    const platforms = raw.platforms.map((x, i) => {
      const name = poolText(x.name),
        method = clean(x.method, 12);
      ensure(name && name !== '合计' && name !== '共用预算', '请为第 ' + (i + 1) + ' 个平台填写独立名称');
      ensure(Object.hasOwn(METHODS, method), '请选择有效的选课方式');
      const points = method === 'points',
        budget = integer(x.budget ?? total, 1, MAX, name + ' 的总分'),
        amount = shared ? total : budget;
      const min = integer(x.min ?? 1, 0, MAX, name + ' 的单课最低分'),
        max = optional(x.max, 1, MAX, name + ' 的单课最高分'),
        step = integer(x.step ?? 1, 1, MAX, name + ' 的投分步长');
      const limit = optional(x.limit, 1, 3000, name + ' 的限报门数');
      let credits = null;
      if (!empty(x.credits)) {
        const s = clean(x.credits, 10);
        ensure(/^\d+(\.\d{1,2})?$/.test(s) && +s > 0 && +s <= 600, name + ' 的学分上限应在 0 到 600 之间');
        credits = +s;
      }
      if (points) {
        ensure(
          min <= (max ?? amount) && (max ?? amount) <= amount,
          name + ' 的最低分、最高分和预算大小不相符'
        );
        ensure(
          step <= amount && Math.ceil(min / step) * step <= Math.floor((max ?? amount) / step) * step,
          name + ' 的单课范围内没有可投的步长倍数'
        );
        if (!shared && x.full === true)
          ensure(budget % step === 0, name + ' 要求用完预算，但总分不是步长的倍数');
      }
      return {
        name,
        method,
        budget,
        min,
        max,
        step,
        limit,
        credits,
        full: x.full === true,
        margin: integer(x.margin ?? 1, 0, MAX, name + ' 的目标加分'),
        note: clean(x.note, 260),
      };
    });
    ensure(new Set(platforms.map((x) => key(x.name))).size === platforms.length, '平台名称不能重复');
    return { shared, total, full: raw.full === true, platforms };
  }
  function get(profile) {
    if (profile.rules) return profile.rules;
    return profile.split === false ? preset('shared') : preset('abc');
  }
  function resolve(rules, name) {
    const s = key(name);
    if (!s && rules.platforms.length === 1) return rules.platforms[0];
    if (!s) return null;
    return rules.platforms.find((x) => key(x.name) === s) || null;
  }
  function effective(p, name) {
    const rules = get(p),
      x = resolve(rules, name);
    if (!x) return null;
    const budget = rules.shared ? rules.total : x.budget,
      step = x.step;
    return {
      ...x,
      budget,
      full: rules.shared ? rules.full : x.full,
      legacy: !p.rules,
      floor: Math.ceil(x.min / step) * step,
      cap: Math.floor((x.max ?? budget) / step) * step,
    };
  }
  const isBid = (r) => r?.method === 'points';
  function label(x) {
    return /^[A-Z]$/.test(x) ? x + ' 平台' : x;
  }
  function summary(p) {
    const r = get(p),
      votes = r.platforms.filter(isBid),
      count = r.platforms.length;
    if (!votes.length) return count === 1 ? METHODS[r.platforms[0].method] : count + ' 个平台 · 无需投分';
    const base = r.shared
      ? '共用 ' + r.total + ' 分'
      : votes.length > 1 && votes.every((x) => x.budget === votes[0].budget)
        ? '各 ' + votes[0].budget + ' 分'
        : votes.length === 1
          ? votes[0].budget + ' 分'
          : '独立预算共 ' + votes.reduce((n, x) => n + x.budget, 0) + ' 分';
    return (
      (votes.length === count ? count + ' 个平台' : count + ' 个平台，' + votes.length + ' 个投分平台') +
      ' · ' +
      base
    );
  }
  function website(raw) {
    const s = clean(raw, 480);
    if (!s) return '';
    ensure(
      !/[\s\\]/.test(s) && !/[?#@]/.test(s),
      '只填学校官网的 HTTPS 入口，请移除账号、查询参数、临时登录链接和锚点'
    );
    let url;
    try {
      url = new URL(s.includes('://') ? s : 'https://' + s);
    } catch {
      throw Error('教务网址无效，请复制学校公布的 HTTPS 入口');
    }
    const domain = url.hostname;
    ensure(
      url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        /^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(domain) &&
        !domain.split('.').some((x) => !x || x.length > 63 || x.startsWith('-') || x.endsWith('-')) &&
        !/(^|\.)(localhost|local|invalid|internal|test|example|onion)$/.test(domain),
      '只支持 HTTPS 网站域名，其他网址请用手动导入'
    );
    ensure(
      !/;(?:jsessionid|sessionid)|(?:^|\/)(?:token|ticket|callback|sso-token)(?:\/|=)|%40|%3f|%23/i.test(
        url.pathname
      ),
      '请使用不含登录信息的学校主页链接'
    );
    return url.href;
  }
  function school(value = {}) {
    return { name: clean(value.name, 65), url: website(value.url) };
  }
  function checkLock(x, rule) {
    if (x == null || !isBid(rule)) return '';
    if (rule.legacy && x === 0) return '';
    if (x < rule.floor || x > rule.cap || x % rule.step)
      return '锁分必须在 ' + rule.floor + ' 至 ' + rule.cap + ' 之间，且为 ' + rule.step + ' 的倍数';
    return '';
  }
  return {
    METHODS,
    STEPS,
    MAX,
    MAX_PLATFORMS,
    DEFAULT_URL,
    blank,
    preset,
    validate,
    get,
    effective,
    resolve,
    poolName,
    poolText,
    key,
    label,
    summary,
    website,
    school,
    checkLock,
    isBid,
  };
})();
if (typeof module !== 'undefined') module.exports = Rules;
