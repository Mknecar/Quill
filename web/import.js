/* 从教务表格识别课程列。主动忽略姓名、学号、院系、班级等身份字段。 */
const Tables = (() => {
  'use strict';
  const M = typeof module !== 'undefined' ? require('./model') : Model;
  const E = typeof module !== 'undefined' ? require('./engine') : Engine;
  const { assert } = M;
  const A = typeof module !== 'undefined' ? require('./adapter') : Adapter;
  const R = typeof module !== 'undefined' ? require('./rules') : Rules;
  const CSV = typeof module !== 'undefined' ? require('../vendor/papaparse.min.js') : QuillCSV;
  const kinds = {
    auto: '智能识别',
    plan: '培养方案',
    classes: '开课教学班',
    grades: '成绩与完成情况',
    history: '历史权重',
    current: '已选课表',
    rules: '平台选课规则',
  };
  const dict = {
    code: '课程代码|课程编号|代码|课程号|课号|code',
    name: '课程名称|课程名|中文名称|名称|name',
    year: '学年|学年度|参考年份|历史学期|年份',
    term: '学年学期|修读学期|实际学期|学期|学期号|当前学期|学期序号|term',
    terms: '建议修读学期|开课学期|建议学期|推荐学期|学期安排|计划学期|开设学期|开课窗口|可选学期|terms',
    type: '课程性质|课程属性|性质|修读要求|是否必修|必选修|选课属性|课程类型|选修类型|修读性质|type',
    group: '学分模块|模块|模块名称|课程组|学分组|所属模块|课程模块|类别|课程类别|课程分类|课程子类别|group',
    section: '课程序号|序号代码|教学班号|教学班编号|教学班|班号|课程班号|section',
    teacher: '教师|教师姓名|授课教师|教师名称|任课教师|主讲教师|授课老师|老师|任课老师|teacher',
    credit: '学分|学分数|课程学分|总学分|credit',
    time: '上课时间|时间安排|时间|上课周次节次|上课时间安排|time',
    exam: '考试时间|考试安排|exam',
    date: '考试日期',
    place: '上课地点|教室|地点|教学地点|place',
    status: '修读状态|状态|修读情况|完成情况|status',
    passed: '是否通过|通过否|是否完成|通过',
    score: '最终|最终成绩|总评成绩|成绩|总评|课程成绩|分数|score',
    gp: '绩点|课程绩点|学分绩点系数|成绩绩点|gp|gpa',
    pool: '平台|选课平台|平台类别|权重平台|pool',
    min: '往年最低权重|往年权重|参考权重|历史最低权重|历史权重|选课最低权重|最低中选权重|最低权重|中选最低权重|最低分|min',
    capacity: '上限人数|容量|课程容量|教学班容量|计划人数|capacity',
    count: '中选人数|实际中选人数|录取人数|count',
    memo: '备注|说明',
  };
  const key = A.key,
    matcher = A.lexical(dict),
    header = matcher.map,
    detect = matcher.detect;
  const kindsOf = (cols) =>
    cols.has('method') && cols.has('pool') && !cols.has('code') && !cols.has('section')
      ? 'rules'
      : cols.has('score') || cols.has('gp') || cols.has('passed')
        ? 'grades'
        : cols.has('min') &&
            !cols.has('time') &&
            !cols.has('capacity') &&
            !cols.has('credit') &&
            !cols.has('pool')
          ? 'history'
          : ['section', 'teacher', 'time', 'pool', 'exam', 'capacity'].some((x) => cols.has(x))
            ? 'classes'
            : 'plan';
  function delimited(raw) {
    assert(typeof raw === 'string' && raw.length <= 6000000, '请分批粘贴小于 6 MB 的表格');
    const s = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'),
      first = s.split('\n', 12).join('\n');
    const sep = first.includes('\t') ? '\t' : first.includes(',') ? ',' : ';',
      rows = [];
    CSV.parse(s, {
      delimiter: sep,
      newline: '\n',
      skipEmptyLines: 'greedy',
      step(data, parser) {
        const bad = data.errors?.some((e) => e.type === 'Quotes');
        if (bad || data.data.length >= 320 || rows.length >= 20001) {
          parser.abort();
          throw Error(bad ? '表格引号未闭合，请从表头重新复制' : '请按批次导入不超过 319 列、2 万行的表格');
        }
        rows.push(data.data.map((x) => String(x).trim()));
      },
    });
    return rows;
  }
  function csv(rows, sep = ',') {
    return CSV.unparse(
      rows.map((r) =>
        r.map((v) => {
          const s = String(v ?? '');
          return /^\s*[=+@\-＝＋－＠]/.test(s) || /^[\t\r\n]/.test(s) ? "'" + s : s;
        })
      ),
      { delimiter: sep, newline: '\r\n', header: false }
    );
  }
  function label(s) {
    return String(s || '')
      .normalize('NFKC')
      .replace(/[\s第]/g, '')
      .replace(/学期$/, '');
  }
  function combinedTerm(year, term) {
    const rawYear = label(year).replace(/[–—~至/]/g, '-').replace(/学年|年度/g, '');
    const part = label(term).replace(/[–—]/g, '-');
    if (!rawYear || !part) return part;
    const dates = rawYear.match(/^(\d{4})(?:-(\d{4}))?$/);
    if (!dates) {
      assert(!/^[12一二上下春秋](季)?$/.test(part), '学年与学期组合无法识别，请核对学年列');
      return part;
    }
    const start = +dates[1];
    assert(!dates[2] || +dates[2] === start + 1, '学年区间不连续');
    if (/^[12一二上下春秋](季)?$/.test(part))
      return start + '-' + (start + 1) + '-' + (/^[1一上秋]/.test(part) ? 1 : 2);
    if (/^\d{4}/.test(part)) assert(+part.slice(0, 4) === start, '学年与学期列的年份冲突');
    return part;
  }
  function termList(v, p, multi = false) {
    let s = label(v);
    if (!s || ['未定', '待定', '不限', '-', '跨学期', '待核'].includes(s)) return [];
    if (['全部', '所有', '全学期', '各'].includes(s)) return Array.from({ length: p.count }, (_, i) => i + 1);
    const year = s.match(/^(\d{4})(?:[-/—~至](\d{4}))?(?:学年|年度)?[-/.]?([12一二上下春秋])(?:季)?$/);
    if (year) {
      assert(!year[2] || +year[2] === +year[1] + 1, '学年区间不连续');
      s = String((+year[1] - p.year) * 2 + (/[1一上秋]/.test(year[3]) ? 1 : 2));
    }
    for (let i = 1; i <= p.count; i++) s = s.replaceAll(E.termLabel(i), String(i));
    const values = [];
    for (const piece of s.split(/[，,、;|/]+/).filter(Boolean)) {
      const range = piece.match(/^(\d{1,2})[-~至—](\d{1,2})$/);
      if (range && multi && +range[2] >= +range[1] && +range[2] <= p.count) {
        for (let i = +range[1]; i <= +range[2]; i++) values.push(i);
      } else if (multi && /^[1-9]{2,9}$/.test(piece) && +piece > p.count && p.count <= 9)
        values.push(...piece.split('').map(Number));
      else if (/^\d{1,2}$/.test(piece)) values.push(+piece);
      else throw new Error('学期格式无法识别，请核对入学年份和学制');
    }
    assert(
      (multi || values.length <= 1) && values.every((x) => x >= 1 && x <= p.count),
      '学期超出学制或格式有误，请先核对入学年份'
    );
    return [...new Set(values)];
  }
  function nature(v) {
    if (/^(?:mandatory|required|compulsory|core)$/i.test(v)) return '必修';
    if (/^(?:optional|elective)$/i.test(v)) return '选修';
    if (/^(?:restricted elective|selective)$/i.test(v)) return '限选';
    if (/限选|限修|限定选修|选必/.test(v)) return '限选';
    if (/必修|必选|^是$/.test(v)) return '必修';
    if (/选修|任选|选课|^否$/.test(v)) return '选修';
    return '';
  }
  function state(r, kind) {
    const v = key(r.status);
    if (v) {
      const list = [
        ['open', '未修|未选|未修读|待修|未完成|open|notstarted|unselected'],
        ['done', '已修|已修读|通过|已完成|完成|已通过|合格|done|completed|passed'],
        ['taking', '在修|在读|修读中|已选|taking|enrolled|inprogress'],
        ['failed', '未通过|不合格|不及格|挂科|重修|failed'],
        ['assigned', '代选|已代选|assigned'],
        ['omit', '暂不考虑|不选|omit'],
      ];
      const found = list.find(([, s]) => s.split('|').includes(v));
      assert(found, '修读状态无法识别，支持已修、在修、已代选、未通过、未修');
      return found[0];
    }
    if (/^(是|已通过|通过|合格|1|yes|true|pass|passed)$/i.test(r.passed)) return 'done';
    if (/在读|在修|修读中/.test(r.memo)) return 'taking';
    if (/^(否|未通过|不通过|0)$/.test(r.passed)) return 'open';
    if (kind === 'current') return 'taking';
    if (r.score) {
      if (/^\d{1,3}(?:\.\d+)?$/.test(r.score) && +r.score <= 100) return +r.score >= 60 ? 'done' : 'failed';
      if (/^(通过|合格|及格|优秀|良好|中等|优|良|中|及|[A-DP][+-]?)$/i.test(r.score)) return 'done';
      if (/^(未通过|不通过|不合格|不及格|缺考|F)$/i.test(r.score)) return 'failed';
    }
    return '';
  }
  function parse(raw, db, mode = 'auto', defaultTerm = db.profile.term, mapping = null) {
    const rows = typeof raw === 'string' ? delimited(raw) : raw;
    assert(Array.isArray(rows) && rows.length >= 2 && rows.length <= 20050, '请连同表头一起复制课程数据');
    const found = detect(rows, mapping?.at ?? -1);
    const at = found.at,
      cols = mapping?.cols ?? found.cols;
    assert(
      Array.isArray(cols) &&
        cols.length === found.raw.length &&
        cols.every((x, i) => !x || (Object.hasOwn(A.titles, x) && !found.blocked[i])),
      '列对应已改变，请重新识别'
    );
    const ambiguous = A.conflictMessage(cols, rows[at]);
    assert(!ambiguous, ambiguous);
    const fields = new Set(cols.filter(Boolean)),
      kind = mode === 'auto' ? kindsOf(fields) : mode,
      p = db.profile;
    assert(Object.hasOwn(kinds, kind), '未知表格类型');
    if (kind === 'rules') return A.ruleImport(rows, { at, cols }, db);
    assert(
      (cols.includes('code') || cols.includes('section')) && cols.filter(Boolean).length >= 2,
      '未识别到课程代码或课程序号。请在「调整列对应」中指定表头。'
    );
    const errors = [],
      notes = new Set(),
      changes = [],
      courses = new Map(db.courses.map((c) => [c.code, c])),
      history = new Map(db.history.map((h) => [M.hk(h), h]));
    const seen = new Set(),
      changed = new Set();
    let fallback = 0,
      identical = 0;
    if (!mapping && found.fuzzy.length) notes.add('部分列名采用近似匹配，请核对列对应。');
    const ignored = cols.filter((c) => !c).length;
    const scoreCol = cols
      .map((c, i) => [c, i])
      .filter(([c]) => c === 'score')
      .sort((a, b) => +key(rows[at][b[1]]).includes('最终') - +key(rows[at][a[1]]).includes('最终'));
    if (scoreCol.length > 1) notes.add('多个成绩列已采用「最终成绩」，请核对。');
    for (let n = at + 1; n < rows.length; n++) {
      const line = rows[n];
      if (!Array.isArray(line) || !line.some((x) => String(x ?? '').trim())) continue;
      try {
        const r = Object.create(null);
        cols.forEach((col, i) => {
          if (col && !r[col]) r[col] = String(line[i] ?? '').trim();
        });
        if (scoreCol.length > 1) r.score = String(line[scoreCol[0][1]] ?? '').trim();
        if (!r.code && !r.section && /合计|小计|总计/.test(line.join(''))) continue;
        assert(
          !line.slice(cols.length).some((v) => String(v ?? '').trim()),
          '列数多于表头，请检查逗号或引号'
        );
        assert(
          r.code || /^[A-Za-z0-9][\w+-]*\.[A-Za-z0-9]{1,5}$/.test(r.section || ''),
          '缺少课程代码，请提供课程代码或完整课程序号'
        );
        const code = M.codeKey(r.code || E.courseKey(r.section)),
          prior = courses.get(code),
          name = M.txt(r.name?.split('\n')[0], 120) || prior?.name;
        const teacher = (r.teacher || '').replace(/\s*简介\s*/g, '').replace(/[\r\n]+/g, '、');
        if (kind === 'history') {
          const h = M.historical({
            code,
            teacher,
            section: r.section,
            year: r.term ? combinedTerm(r.year, r.term) : r.year,
            min: r.min,
            count: r.count,
          });
          assert(h.min !== null, '缺少最低权重');
          const k = M.hk(h);
          assert(!seen.has(k), '同一历史记录出现多次，请区分学年或班号');
          seen.add(k);
          if (JSON.stringify(history.get(k)) === JSON.stringify(h)) {
            identical++;
            continue;
          }
          changes.push({
            code,
            name: name || code,
            detail: [h.year, h.section, teacher, '最低 ' + h.min + ' 分'].filter(Boolean).join(' · '),
            update: history.has(k),
          });
          history.set(k, h);
          continue;
        }
        assert(name, '找不到课程名称，请先导入培养方案或补上名称');
        const c = prior ? structuredClone(prior) : { code, name, sections: [], terms: [] };
        if (prior && r.name && E.normalized(prior.name) !== E.normalized(name))
          notes.add('部分课程同代码异名，沿用已有名称，请核对对应关系');
        const isPlan = kind === 'plan',
          hasSection = ['classes', 'current'].includes(kind);
        if (r.credit && (!prior || c.credit === null || isPlan || kind === 'grades')) {
          const credit = M.number(r.credit, 80, '学分');
          if (prior && prior.credit !== null && prior.credit !== credit)
            notes.add('部分课程学分有变化，请核对学分和认定规则');
          c.credit = credit;
        }
        if (isPlan || !prior || c.type === '待核')
          c.type = nature(r.type || '') || nature(r.group || '') || c.type || '待核';
        if (r.group && (isPlan || !prior || c.group === '未分组')) c.group = r.group;
        const v = combinedTerm(r.year, r.term);
        if (r.terms || (isPlan && v)) c.terms = termList(r.terms || v, p, true);
        const parsed = isPlan ? null : termList(v, p)[0],
          t = parsed || defaultTerm;
        const status = state(r, kind),
          info = [];
        if (hasSection || status === 'taking' || status === 'assigned') {
          if (!parsed) fallback++;
        } else if ((status === 'done' || status === 'failed') && !parsed && !c.taken) {
          notes.add('部分已出成绩的课程缺实际修读学期，计入进度后保留学期待核');
        }
        if (kind === 'current') {
          assert(!seen.has(code), '已选课表中同一课程有多行，无法确定当前班次。请保留实际班次，同班多个时段用分号合并，候选班请选「教学班」。');
          seen.add(code);
          assert(['taking', 'assigned', 'done'].includes(status), '已选课表中含未选或未通过课程，请核对导入类型');
        }
        const duplicate = code + '@' + (hasSection ? t + '|' + (r.section || '') : '');
        assert(!seen.has(duplicate), '同一课程出现多次，请为不同班次补课程序号，重修记录请保留一条');
        seen.add(duplicate);
        if (hasSection) {
          const number = r.section || '',
            old = c.sections.find((s) => s.term === t && s.section === number);
          assert(
            !old || number || !teacher || !old.teacher || teacher === old.teacher,
            '同课教师不同，请填写不同课程序号'
          );
          let s = { ...old, term: t, section: number };
          for (const f of ['capacity', 'time', 'place', 'min', 'exam']) {
            if (r[f]) s[f] = r[f];
            else if (fields.has(f) && f !== 'min' && old?.[f]) {
              s[f] = null;
              notes.add('部分班次表格中的时间、考场或容量已留空，原值将清除，请核对');
            }
          }
          if (r.date && r.exam && !r.exam.includes(r.date)) s.exam = r.date + ' ' + r.exam;
          if (fields.has('teacher')) {
            if (old && E.teacherKey(old.teacher) !== E.teacherKey(teacher) &&
                (old.teacher || old.pref !== 'normal' || old.lock != null || old.min != null || old.reservePool)) {
              assert(M.sk(old) !== c.pick, '已选班次的教师变更或留空，请先核对教师并移出原草案，或在列对应中跳过该列');
              s.min = r.min || null;
              s.pref = 'normal';
              s.lock = null;
              s.order = null;
              s.reservePool = false;
              notes.add('部分班次教师变更或留空，已清除原班次偏好、锁分、排序和参考线');
            }
            s.teacher = teacher;
          }
          if (fields.has('pool')) {
            s.pool = R.poolText(r.pool);
            if (old?.pool && R.key(old.pool) !== R.key(s.pool)) {
              assert(M.sk(old) !== c.pick, '已选班次的平台变更，请先核对并移出原草案');
              s.lock = null;
              s.reservePool = false;
              s.order = null;
              s.min = r.min || null;
              notes.add('部分班次更换了平台，已移除原平台的锁分、独占、排序和参考线');
            }
            if (!R.resolve(R.get(p), s.pool))
              notes.add('存在未配置的平台，导入后可在「学校与规则」中按表格名称添加。');
          }
          if (r.order) s.order = r.order;
          s = M.section(s, p.count);
          M.addSection(c, s);
          if (kind === 'current' && c.status !== 'done') c.pick = M.sk(s);
          info.push(E.termLabel(t), s.section, s.teacher || '教师待定', s.pool ? R.label(s.pool) : '平台待核',
            s.time || '时间待定', s.exam ? '考试 ' + s.exam : '考试待定',
            s.min != null ? '参考 ' + s.min + ' 分' : '', s.capacity != null ? '容量 ' + s.capacity : '');
        }
        if (
          status &&
          (!prior ||
            !M.closed(c) ||
            (kind === 'grades' && status === 'done') ||
            (kind === 'current' && c.status !== 'done'))
        ) {
          c.status = c.status === 'assigned' && kind === 'current' ? 'assigned' : status;
          if (status !== 'open') {
            c.taken = status === 'done' || status === 'failed' ? parsed || c.taken || null : t;
            if (c.pick && M.picked(c)?.term !== c.taken) c.pick = null;
          }
        } else if (status && c.status !== status)
          notes.add('保留了已有的已修、在修或代选状态，请核对重修记录');
        if (kind === 'grades') {
          if (r.score && (!status || c.status === status)) c.score = r.score;
          if (parsed && c.taken == null && M.closed(c)) c.taken = parsed;
          if (r.gp && !['-', '--', '暂无', '—'].includes(r.gp) && (!status || c.status === status))
            c.gp = r.gp;
          if (!status) notes.add('有成绩无法确定通过状态，请在课程详情核对');
          info.push(E.termLabel(c.taken), c.score, c.gp != null ? '绩点 ' + c.gp : '');
        }
        const result = M.course(c, p.count);
        if (JSON.stringify(prior) === JSON.stringify(result)) {
          identical++;
          continue;
        }
        courses.set(code, result);
        changed.add(code);
        if (isPlan) info.push(result.type, result.group, result.terms.map(E.termLabel).join(' / '));
        info.push(result.credit === null ? '学分待核' : result.credit + ' 学分', M.STATUS[result.status]);
        changes.push({ code, name: result.name, detail: info.filter(Boolean).join(' · '), update: !!prior });
      } catch (e) {
        errors.push('第 ' + (n + 1) + ' 行 · ' + e.message);
      }
    }
    if (fallback) notes.add(fallback + ' 行缺少实际学期，暂按' + E.termLabel(defaultTerm) + '处理，请核对');
    if (kind === 'grades' && fields.has('score'))
      notes.add('未写通过状态时按百分制 60 分及格判断，请核对等级制与重修记录');
    if (ignored) notes.add('已跳过 ' + ignored + ' 列无关或无法识别的字段');
    const next = M.check({ ...db, courses: [...courses.values()], history: [...history.values()] });
    return { kind, next, errors, notes: [...notes], changes, identical, changed: changed.size };
  }
  const templates = {
    rules: [
      '平台名称',
      '选课方式',
      '预算模式',
      '投分总数',
      '单课最低分',
      '单课最高分',
      '投分步长',
      '限报门数',
      '学分上限',
      '必须用完',
    ],
    plan: ['课程代码', '课程名称', '学分', '课程性质', '模块', '建议学期', '状态'],
    classes: [
      '课程代码',
      '课程名称',
      '学分',
      '学期',
      '课程序号',
      '教师',
      '上课时间',
      '上课地点',
      '考试时间',
      '平台',
      '参考权重',
      '课程容量',
    ],
    grades: ['课程代码', '课程名称', '学分', '修读学期', '成绩', '绩点', '状态'],
    history: ['课程代码', '教师', '课程序号', '历史学期', '最低权重', '中选人数'],
  };
  return { kinds, templates, parse, delimited, csv, key, header, detect, termList, combinedTerm, state, nature };
})();
if (typeof module !== 'undefined') module.exports = Tables;
