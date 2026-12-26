/* 在本机用表头适配课程字段和选课规则。不存原始表头、学生标识或站点授权。 */
const Adapter = (() => {
  'use strict';
  const R = typeof module !== 'undefined' ? require('./rules') : Rules;
  const Fuzzy = typeof module !== 'undefined' ? require('../vendor/fuse.basic.min.cjs') : QuillFuse;
  const extra = {
    code: '课程编码|课程ID|课程代号|教学课程号|课程序列码|教学计划课程代码|课程代码英文|Course ID|Course Code|Course No.|Subject Code|Module Code|Course Number|kch|kcdm',
    name: '科目名称|课程中文名称|课程名称中文|课程名称(中文)|课程名称(中)|中文课程名|课程标题|教学科目|Course|Course Title|Course Name|Module Name|Module Title|Subject Name|课程|kcmc',
    section:
      '选课课号|开课课号|教学班序号|开课编号|教学班代码|教学班名称|选课序号|课程序号(教学班)|教学班标识|选课号|班次编号|课序号|Section Number|Section ID|Class No.|CRN',
    teacher:
      '上课教师|任课教师姓名|主讲教师姓名|任课教师(职称)|授课教师姓名|教师信息|教师名|教学教师|讲师|Instructor|Lecturer|Instructor Name|Teaching Staff|任课人',
    credit: '单课学分|学分值|课程学分数|修读学分|Credits|Credit Hours|Units|Credit Points|ECTS',
    terms: '建议开课学期|拟开学期|修读学期建议|开课年级学期|计划修读学期|Recommended Term|Offered Terms',
    term: '开课学年学期|学年/学期|所在学期|学期名称|学期学年|学期编码|第几学期|修课学期|Semester|Academic Term|Term Number',
    type: '课程修读性质|必选类别|必选修标志|修课类别|必选修类别|选课性质|课程属性名称|必修/选修|Course Type|Requirement',
    group:
      '培养模块|修读模块|学分类型|课程模块名称|课程归属|学分归属|所属课程组|方向模块|Category|Course Group|Module Group',
    time: '上课周节|上课时段|授课时间|周次与节次|上课安排|课程安排|上课时间地点|上课时间和地点|周学时安排|教学时间|Meeting Time|Class Time|Schedule|Timetable',
    campus: '校区名称|开课校区|上课校区|Campus',
    load: '已选/上限|已选人数/容量/余量|已选人数/上限人数/剩余人数|Enrolled/Capacity|Enrolled/Capacity/Remaining',
    registered: '已选|选课人数|当前人数|已报名人数|Enrolled|Current Enrollment|Seats Taken',
    left: '余量|剩余|剩余名额|剩余容量|可选人数|Available Seats|Seats Left|Remaining|Seats Available',
    place: '授课地点|上课教室|教室名称|教学场地|Room|Venue|Location|Classroom',
    exam: '考试日期及时间|考试时间安排|Exam Time|Final Exam',
    score: '总成绩|期末总评|学期成绩|课程总评|Grade|Final Grade|Mark',
    gp: '成绩绩点值|绩点值|Grade Point|Grade Points',
    status: '完成状态|选课状态|课程状态|学习状态|Enrollment Status',
    passed: '通过标志|是否及格|是否合格|Passed',
    capacity: '选课容量|课容量|人数上限|最大人数|限选人数|上限|Seats|Capacity Limit',
    pool: '平台名称|平台名|选课分区|选课分组|选课平台名称|分区|选课类别|Platform|Pool Name|Bid Pool',
    min: '最低录取权重|上年最低权重|历年最低分|投分参考|Bid Cutoff|Minimum Winning Bid',
    method:
      '选课规则|选课机制|选课模式|选课方式|选课方法|录取方式|选课类型|Selection Method|Allocation Method',
    budget:
      '投分总数|总投分|总分预算|总权重|权重总数|平台总分|投分总额|投分预算|可用权重|总分|总点数|可用分数|Budget|Total Points',
    scope: '预算模式|预算类型|分数模式|Budget Type',
    floor: '单课最低分|最低投分|单门最低分|单门下限|最低可投|Min Bid',
    ceiling: '单课最高分|单门最高分|最高投分|单课上限|最高可投|单门上限|Max Bid',
    step: '投分步长|权重步长|分值步长|最小单位|步长|Bid Step',
    limit: '限报门数|最多门数|限选门数|门数上限|限选课程数|Max Courses',
    creditsLimit: '上限学分|选课学分上限|学分上限|最多学分|Max Credits',
    full: '必须用完|是否用完|强制用完|Use All',
    order: '志愿顺序|志愿序号|优先顺序|Preference Order|Rank Order',
  };
  const titles = {
    code: '课程代码',
    name: '课程名称',
    credit: '学分',
    term: '修读学期',
    terms: '建议学期',
    year: '学年',
    type: '课程性质',
    group: '学分模块',
    teacher: '教师',
    section: '课程序号',
    time: '上课时间',
    place: '上课地点',
    exam: '考试时间',
    date: '考试日期',
    status: '修读状态',
    passed: '是否通过',
    score: '成绩',
    gp: '绩点',
    pool: '平台名称',
    capacity: '课程容量',
    campus: '校区',
    load: '已选/上限/剩余',
    registered: '已选人数',
    left: '剩余人数',
    min: '参考权重',
    count: '中选人数',
    memo: '备注',
    method: '选课方式',
    budget: '投分总数',
    floor: '单课最低分',
    ceiling: '单课最高分',
    step: '投分步长',
    limit: '限报门数',
    creditsLimit: '学分上限',
    scope: '预算模式',
    full: '必须用完',
    order: '志愿顺序',
  };
  const safeHeader = (s) =>
    !/学号|证件|身份证|电话|联系|手机|邮箱|密码|姓名(?!\S)|住址|民族|出生|考生号|证号|账号|账户|一卡通|序列号|微信|性别|student|userid|username|password|passport|e-?mail|mobile|phone|address|cookie|token|session|secret|login|identity|nationalid|@|\d{7,}/i.test(
      s
    ) || /^(教师|主讲教师|授课教师|任课教师|老师)姓名$/.test(s);
  const key = (s) =>
    String(s ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s*_：:]/g, '')
      .replace(/\((学分|分|人|必填|可选|中文|门|points?|units?)\)/g, '');
  function lexical(dict) {
    const map = new Map();
    for (const source of [dict, extra, titles])
      for (const [k, v] of Object.entries(source)) for (const x of v.split('|')) map.set(key(x), k);
    const candidates = [...map.keys()].filter(
      (x) =>
        x.length >= 4 &&
        x.length < 32 &&
        !['memo', 'score', 'gp', 'min', 'budget', 'passed', 'load', 'registered', 'left', 'campus'].includes(map.get(x))
    );
    const fuse = new Fuzzy(candidates, {
      includeScore: true,
      threshold: 0.26,
      ignoreLocation: true,
      ignoreFieldNorm: true,
    });
    const cache = new Map();
    function suggest(value) {
      const s = key(value);
      if (!s || !safeHeader(s) || s.length > 50) return '';
      if (map.has(s)) return map.get(s);
      if (s.length < 4 || s.length > 31) return '';
      if (cache.has(s)) return cache.get(s);
      const choices = fuse.search(s, { limit: 4 }).filter((x) => Math.abs(x.item.length - s.length) <= 2);
      let result = '';
      if (choices[0]) {
        const a = map.get(choices[0].item),
          b = choices.find((x) => map.get(x.item) !== a);
        if (!b || b.score - choices[0].score > 0.04) result = a;
      }
      if (cache.size > 600) cache.clear();
      cache.set(s, result);
      return result;
    }
    function detect(rows, force = -1) {
      let best = null;
      for (let i = 0; i < Math.min(rows.length, 32); i++) {
        if (force >= 0 && i !== force) continue;
        const row = rows[i];
        if (!Array.isArray(row) || row.length > 320) continue;
        const raw = row.map(key),
          cols = raw.map((x) => (safeHeader(x) ? map.get(x) || '' : ''));
        const known = cols.filter(Boolean).length;
        const score =
          known +
          (cols.includes('code') || cols.includes('section') ? 5 : 0) +
          (cols.includes('pool') && cols.includes('method') ? 5 : 0) +
          (cols.includes('name') ? 1 : 0);
        if (!best || score > best.score)
          best = { at: i, cols, score, raw, labels: row.map((x) => String(x ?? '').slice(0, 64)) };
        if (score >= 9 && force < 0) break;
      }
      if (!best) throw Error('请选择带表头的表格');
      const fuzzy = [];
      best.raw.forEach((s, i) => {
        if (!best.cols[i] && s && safeHeader(s)) {
          const f = suggest(s);
          if (f && !best.cols.includes(f)) {
            best.cols[i] = f;
            fuzzy.push(i);
          }
        }
      });
      return { ...best, fuzzy, blocked: best.raw.map((x) => !safeHeader(x)) };
    }
    return { map, suggest, detect };
  }
  function method(raw) {
    const s = key(raw);
    for (const [type, re] of [
      [
        'points',
        /^(?:按)?(?:权重|选课权重|投分|权重投分|积分|分配权重|投点|点数|志愿点|points?|bid|bidding)(?:制|选课)?$/,
      ],
      ['first', /^(先到先得|先选先得|抢课|顺序选课|实时选课|fcfs|firstcomefirstserved)$/],
      ['lottery', /^(抽签|抽签制|随机|随机抽签|摇号|随机筛选|随机分配|lottery|random)$/],
      ['rank', /^(志愿|志愿排序|志愿优先|志愿制|志愿顺序|按志愿|rank|ranked|preference)$/],
      ['manual', /^(自定义|自定义说明|其他|手动|manual)$/],
    ])
      if (re.test(s)) return type;
    return '';
  }
  function conflictMessage(cols, labels) {
    for (const col of new Set(cols.filter(Boolean))) {
      const indices = cols.flatMap((key, i) => key === col ? [i] : []);
      if (indices.length === 1) continue;
      if (col === 'score' && indices.filter(i => key(labels?.[i]).includes('最终')).length === 1) continue;
      return '第 ' + indices.map(i => i + 1).join('、') + ' 列都对应「' + titles[col] +
        '」。请在「调整列对应」中只保留一个，其余选「跳过这列」。';
    }
    return '';
  }
  function ruleImport(rows, h, db) {
    const problem = conflictMessage(h.cols, rows[h.at]);
    if (problem) throw Error(problem);
    const errors = [],
      notes = new Set(),
      changes = [],
      platforms = [],
      budgets = new Set();
    let shared = null,
      full = null;
    const isYes = (x) => ['是', '必须', '用完', '1', 'yes', 'true'].includes(key(x));
    const isNo = (x) => ['否', '可留余分', '0', 'no', 'false'].includes(key(x));
    for (let i = h.at + 1; i < rows.length; i++) {
      const a = rows[i];
      if (!a.some((x) => String(x ?? '').trim())) continue;
      const f = (k) => String(a[h.cols.indexOf(k)] ?? '').trim();
      try {
        if (a.slice(h.cols.length).some(v => String(v ?? '').trim()))
          throw Error('列数多于表头，请检查逗号或引号');
        const name = R.poolText(f('pool')),
          mode = method(f('method'));
        if (!name || !mode) throw Error('请核对平台名称和选课方式，无法识别的可改为「自定义」');
        const rawScope = key(f('scope'));
        if (
          rawScope &&
          ![
            '共享',
            '共用',
            '统一',
            '合并',
            '合计',
            '共用预算',
            'shared',
            '独立',
            '独立预算',
            '分平台',
            'separate',
          ].includes(rawScope)
        )
          throw Error('预算模式请填共用或独立');
        const common = /共享|共用|统一|合并|合计|shared/.test(rawScope);
        if (mode === 'points') {
          if (shared != null && shared !== common) throw Error('同一份表的预算模式需一致');
          shared = common;
          if (!f('budget')) throw Error('投分平台缺少总分');
          budgets.add(+f('budget'));
          if (f('full') && !isYes(f('full')) && !isNo(f('full'))) throw Error('必须用完请填是或否');
          if (common && full != null && full !== isYes(f('full')))
            throw Error('共用预算需使用一致的用完要求');
          if (common) full = isYes(f('full'));
        }
        const item = {
          ...R.blank(0, mode),
          name,
          limit: f('limit') || null,
          credits: f('creditsLimit') || null,
        };
        if (mode === 'points')
          Object.assign(item, {
            budget: f('budget'),
            min: f('floor') || '1',
            max: f('ceiling') || null,
            step: f('step') || '1',
            full: isYes(f('full')),
          });
        if (!f('scope') && mode === 'points') notes.add('缺少预算模式时按各平台独立计算，请核对。');
        if (!f('floor') && mode === 'points') notes.add('未填写单课最低分时按 1 分处理，请核对。');
        const policy = R.validate({ platforms: [item] }).platforms[0];
        platforms.push(policy);
        changes.push({
          code: '规则',
          name,
          detail: [
            R.METHODS[mode],
            mode === 'points'
              ? (common ? '共用 ' : '独立 ') +
                policy.budget +
                ' 分 · 单门 ' +
                policy.min +
                '–' +
                (policy.max ?? policy.budget) +
                ' · 步长 ' +
                policy.step +
                (policy.full ? ' · 必须用完' : '')
              : '无需投分',
            policy.limit ? '限报 ' + policy.limit + ' 门' : '',
            policy.credits ? '最多 ' + policy.credits + ' 学分' : '',
          ]
            .filter(Boolean)
            .join(' · '),
          update: true,
        });
      } catch (err) {
        errors.push('第 ' + (i + 1) + ' 行 · ' + err.message);
      }
    }
    const next = structuredClone(db);
    try {
      if (shared && budgets.size > 1) throw Error('共用预算的总分必须一致');
      if (platforms.length) {
        next.profile.rules = R.validate({
          platforms,
          total: [...budgets][0] || 100,
          shared: !!shared,
          full: !!full,
        });
        next.profile.split = !shared;
      } else if (!errors.length) throw Error('没有找到平台规则');
    } catch (e) {
      errors.push(e.message);
    }
    notes.add('确认后将替换现有平台和规则，保留课程、已修状态与锁分。请核对平台名称和学校原文。');
    return { kind: 'rules', next, errors, notes: [...notes], changes, identical: 0, changed: 0 };
  }
  async function fingerprint(headers, origin, kind) {
    if (!globalThis.crypto?.subtle) return '';
    const bytes = new TextEncoder().encode(JSON.stringify([origin, kind, headers.map(key)]));
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  function layouts(items = []) {
    if (!Array.isArray(items) || items.length > 32) throw Error('列对应记录格式无效');
    return items.map((item) => {
      if (
        !item ||
        !/^[0-9a-f]{64}$/.test(item.id) ||
        !Array.isArray(item.cols) ||
        item.cols.length > 320 ||
        item.cols.some((c) => c !== '' && !Object.hasOwn(titles, c))
      )
        throw Error('列对应记录无效');
      return { id: String(item.id), cols: item.cols.slice() };
    });
  }
  return { lexical, titles, method, conflictMessage, ruleImport, safeHeader, key, fingerprint, layouts };
})();
if (typeof module !== 'undefined') module.exports = Adapter;
