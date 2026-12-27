/* 补选余量预览。只消费一次获准的可见表格或手工表，不请求网络，不更改课表。 */
const SeatRadar = (() => {
  'use strict';
  const E = typeof module !== 'undefined' ? require('./engine') : Engine;
  const M = typeof module !== 'undefined' ? require('./model') : Model;
  const T = typeof module !== 'undefined' ? require('./import') : Tables;
  const A = typeof module !== 'undefined' ? require('./adapter') : Adapter;
  const template = ['教学班号', '课程名称', '教师', '校区', '上课时间', '已选/上限/剩余'];
  const norm = s => String(s ?? '').normalize('NFKC').trim();
  const code = s => norm(s).toUpperCase();
  const invalid = () => { throw Error('人数格式不完整或前后不一致'); };

  function seats(row) {
    let used = norm(row.registered), cap = norm(row.capacity), left = norm(row.left);
    const raw = norm(row.load).replace(/\s*[/|]\s*/g, '/');
    // 同时给出合并列和独立列时，先分别核对原始格式，避免数值转换掩盖错列。
    if ((used && !/^\d{1,6}$/.test(used)) || (cap && !/^\d{1,6}$/.test(cap)) ||
        (left && !/^[+-]?\d{1,6}$/.test(left))) return invalid();
    if (raw) {
      const match = /^(\d{1,6})\/(\d{1,6})(?:\/([+-]?\d{1,6}))?$/.exec(raw);
      if (!match) return invalid();
      if ((used && +used !== +match[1]) || (cap && +cap !== +match[2]) ||
          (left && match[3] && +left !== +match[3])) return invalid();
      used = match[1]; cap = match[2]; left = match[3] || left;
    }
    if (cap && !+cap) return invalid();
    if (cap && used) {
      if (left && +left !== cap - used) return invalid();
      return { used: +used, capacity: +cap, left: cap - used };
    }
    if (!left || (cap && +left > +cap) || (used && +used + +left <= 0)) return invalid();
    return { used: used ? +used : null, capacity: cap ? +cap : null, left: +left };
  }

  function meetings(raw){
   const slots=[];
   // 只把带节次的英文星期映射为周几。钟点制没有本校的节次对照，保留为待核。
   const weekdays={mon:'一',tue:'二',wed:'三',thu:'四',fri:'五',sat:'六',sun:'日'};
   const dayNames=/\b(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi;
   const text=String(raw||'').normalize('NFKC')
     .replace(dayNames,(word,offset,full)=>/^\s*\d{1,2}(?:\s*[-,~–—]\s*\d{1,2})*\s*(?:节|\[|\(|$|;)/.test(full.slice(offset+word.length))?'周'+weekdays[word.slice(0,3).toLowerCase()]:word).replace(/[~—–－至]/g,'-').replace(/星期|礼拜/g,'周')
     .replace(/、/g,',').replace(/[ \t]+/g,' ').replace(/ *([,-]) */g,'$1');
   // 先切星期和节次，再从相邻两段之间取周次。不能把下一段的第 7 周吃到当前段。
   const days=[...text.matchAll(/周([一二三四五六日天1-7])\s*第?\s*(\d{1,2}(?:[-,]\d{1,2})*)\s*节?/g)];
   let missing=/待定|待排|另行|待通知|未定|待确认|\b(?:tba|tbd)\b|\d{1,2}:\d{2}/i.test(text)||dayNames.test(text)||days.length!==(text.match(/周[一二三四五六日天]|周[1-7](?=\s*第?\s*\d)/g)||[]).length;
   let last=0;
   for(let i=0;i<days.length;i++){
    const m=days[i],end=m.index+m[0].length;
    const before=text.slice(last,m.index).trim();
    const after=text.slice(end,days[i+1]?.index??text.length);
    const tokens=[...before.matchAll(/(?:\([单双]\)|[单双])? *第? *\d{1,2}(?:-\d{1,2})?(?:,\d{1,2}(?:-\d{1,2})?)* *周(?:\([单双]\))?/g)];
    let cut=before.length,weeks='';
    for(const token of tokens.reverse()){
     if(!/^[\s,]*$/.test(before.slice(token.index+token[0].length,cut)))break;
     if(token.index>0&&/\d/.test(before[token.index-1])&&/^\d/.test(token[0]))break;
     weeks=token[0]+(weeks?','+weeks:'');
     cut=token.index;
    }
    last=end;
    if(!weeks){
     const back=after.match(/^\s*(\[[\d单双第周, -]+\]|\([\d单双第周, -]+\)|第?\d{1,2}(?:-\d{1,2})?周)/);
     if(!back){missing=true;continue}
     weeks=back[1];last+=back[0].length;
    }
    if(!/\d/.test(weeks)||/^[,\-]|[-,]$/.test(weeks)||/[,－-]/.test(text[end]||'')){missing=true;continue}
    const periods=m[2].split(',').map(p=>p.split('-').map(Number));
    let first=periods[0][0],finish=first-1;
    for(const [a,b=a] of periods){
     if(a!==finish+1||b<a){missing=true;finish=0;break}
     finish=b;
    }
    if(!finish)continue;
    const parsed=E.slots('周'+m[1]+' '+first+'-'+finish+' '+weeks);
    if(parsed.invalid.length||parsed.slots.length!==1||parsed.slots[0].unsure){missing=true;continue}
    slots.push(parsed.slots[0]);
   }
   return {slots,missing:missing||!slots.length};
  }

  function weekRanges(mask) {
    const ranges = [];
    for (let i = 1; i <= 30; i++) {
      if (!(mask & (1 << (i - 1)))) continue;
      const first = i;
      while (i < 30 && (mask & (1 << i))) i++;
      ranges.push(first === i ? String(i) : first + '–' + i);
    }
    return ranges.join('、');
  }

  function review(row, held) {
    const same = held.find(r => r.code === row.code && r.section === row.section) ||
      held.find(r => r.code === row.code);
    const next = meetings(row.time);
    const hits = new Set();
    for (const course of held) {
      if (course === same && course.section === row.section) continue;
      for (const a of course.schedule.slots) for (const b of next.slots) {
        const from = Math.max(a.a, b.a), end = Math.min(a.b, b.b), mask = a.mask & b.mask;
        if (a.day !== b.day || !mask || from > end) continue;
        hits.add(course.name + ' · 周' + ' 一二三四五六日'[a.day] + ' ' +
          from + (end === from ? '' : '–' + end) + ' 节 · ' + weekRanges(mask) + ' 周');
      }
    }
    if (same) return { state: 'held', detail: ['同课已选 ' + (same.section || same.code), ...hits].join('\n') };
    if (hits.size) return { state: 'busy', detail: [...hits].join('\n') };
    const reason = !held.length ? '尚无本学期已选课表' : next.missing ? '候选班的周次或节次不完整' :
      held.some(c => c.schedule.missing) ? '已选课表有时段待核' : '';
    return { state: reason ? 'check' : 'clear', detail: reason };
  }

  // 行号只属于一次预览，不序列化。传给桌面端的选择不含课表、姓名或页面地址。
  const links = new WeakMap();
  function followRows(snapshot, picks) {
    const source = links.get(snapshot);
    M.assert(source && Array.isArray(picks) && picks.length > 0 && picks.length <= 20,
      '请从教务原表中关注 1 到 20 个班，使用原表头再试');
    const chosen = new Set();
    return picks.map(item => {
      const pos = source.get(item);
      M.assert(pos && !chosen.has(item.section) && ['clear','check'].includes(item.state),
        '班号有重复、已选、时间冲突或记录已变，请重新核对');
      chosen.add(item.section);
      return {row:pos, clear:item.state === 'clear'};
    });
  }

  function scan(rows, mapping, db, term) {
    M.assert(Number.isInteger(term) && term >= 1 && term <= db.profile.count, '请先选择对照学期');
    M.assert(Array.isArray(rows) && rows.length > 1 && rows.length <= 20050, '请导入带表头的可选班次');
    const { at, cols } = mapping, original = T.detect(rows, at);
    M.assert(at === original.at && cols.length === original.raw.length &&
      cols.every((x, i) => !x || (Object.hasOwn(A.titles, x) && !original.blocked[i])), '请重新核对表头');
    const problem = A.conflictMessage(cols, rows[at]);
    M.assert(!problem, problem);
    M.assert(cols.includes('section'), '余量雷达需要教学班号，请调整列对应');
    M.assert(cols.includes('load') || cols.includes('left') || (cols.includes('registered') && cols.includes('capacity')),
      '需要「已选/上限/剩余」、单独的剩余人数，或已选人数与容量两列');
    const held = M.schedule(db,term).filter(c => ['taking','assigned'].includes(c.status))
      .map(c => ({ code: code(c.code), section: code(c.section), name: c.name, schedule: meetings(c.time) }));
    const records = new Map(), invalidKeys = new Set(), issues = [];
    const indexes = new Map();
    let outside = 0, implicit = 0;
    for (let i = at + 1; i < rows.length; i++) {
      const line = rows[i];
      if (!Array.isArray(line) || !line.some(v => norm(v))) continue;
      let key = '';
      try {
        M.assert(!line.slice(cols.length).some(v => norm(v)), '列数与表头不一致');
        const r = Object.create(null);
        cols.forEach((k,j) => { if (k) r[k] = norm(line[j]); });
        const section = code(M.txt(r.section,64));
        M.assert(section && !/[\r\n]/.test(section), '缺少唯一的教学班号');
        indexes.set(section, indexes.has(section) ? 0 : i);
        if (r.year && !r.term) throw Error('只有学年，缺少学期');
        if (r.term) {
          const terms = T.termList(T.combinedTerm(r.year,r.term),db.profile);
          M.assert(terms.length === 1, '请核对该行学期');
          if (terms[0] !== term) { outside++; continue; }
        } else implicit++;
        const subject = code(r.code || section.replace(/\.[A-Z0-9]+$/,''));
        key = JSON.stringify([subject,section]);
        const row = { code: M.txt(subject,64), section, name: M.txt(r.name,120) || subject,
          teacher: M.txt(r.teacher,100), campus: M.txt(r.campus,64), time: M.txt(r.time,550),
          ...seats(r) };
        if (records.has(key)) {
          M.assert(JSON.stringify(records.get(key)) === JSON.stringify(row), '同班多条记录不一致，已排除该班');
          continue;
        }
        records.set(key,row);
      } catch (err) {
        if (key) invalidKeys.add(key);
        issues.push('第 ' + (i + 1) + ' 行 · ' + err.message);
      }
    }
    for (const key of invalidKeys) records.delete(key);
    const items = [...records.values()].map(row => ({...row, ...review(row,held)}));
    const snapshot = { items, confirmed: held.length, issues, outside, implicit, term };
    if (!mapping.custom && at === 0 && cols.every((k,i) => !k || k === T.header.get(A.key(rows[at][i])))) {
      links.set(snapshot, new Map(items.map(x=>[x,indexes.get(x.section)])));
    }
    return snapshot;
  }
  function filter(snapshot, targets = '', query = '') {
    const order = new Map();
    for (const word of code(targets).split(/[\s,;、]+/)) if (word && !order.has(word)) order.set(word,order.size);
    const keys = code(query).split(/\s+/).filter(Boolean);
    const rank = x => Math.min(order.get(x.section) ?? Infinity,order.get(x.code) ?? Infinity);
    const group = x => x.left <= 0 ? 4 : ['clear','check','busy','held'].indexOf(x.state);
    return snapshot.items.filter(x => {
      if (order.size && rank(x) === Infinity) return false;
      const hay = code([x.section,x.code,x.name,x.teacher,x.campus,x.time].join(' '));
      return keys.every(k => k.startsWith('-') && k.length > 1 ? !hay.includes(k.slice(1)) : hay.includes(k));
    }).sort((a,b) => group(a)-group(b) || rank(a)-rank(b) || b.left-a.left || a.section.localeCompare(b.section));
  }
  return { template, scan, filter, followRows, canFollow: snapshot => links.has(snapshot) };
})();
if (typeof module !== 'undefined') module.exports = SeatRadar;
