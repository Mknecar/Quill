/* 只记本次打开期间的关注班和上一张表的简要数值，不保留历史表格。 */
const radarWatchScopes = new Map();
const radarWatchLimit = 20;
let radarWatchEpoch = 0;

function radarWatchState(scope) {
  const fresh = {items: [], capturedAt: null};
  if (typeof scope !== 'string' || !scope) return fresh;
  const state = radarWatchScopes.get(scope) || fresh;
  radarWatchScopes.delete(scope);
  radarWatchScopes.set(scope, state);
  if (radarWatchScopes.size > 8) radarWatchScopes.delete(radarWatchScopes.keys().next().value);
  return state;
}

const radarWatchFields = {name:'课程名称', teacher:'教师', campus:'校区', time:'时段'};
const radarWatchCompareFields = [...Object.keys(radarWatchFields),'left','used','capacity','state'];
const radarWatchKey = x => JSON.stringify([x.code,x.section]);
const radarWatchNotes = x => ({left:x.left, used:x.used ?? null, capacity:x.capacity ?? null, state:x.state});
const radarWatchDate = v => Number.isFinite(v) && v > 0 && Number.isFinite(new Date(v).getTime()) ? v : null;

function showSeatRadar(root, snapshot, ui) {
  'use strict';
  const {h, b, field, grid, check, toast, msg, term} = ui;
  const {confirmed, issues, implicit, outside} = snapshot;
  const labels = {clear:'上课不冲突', busy:'上课冲突', check:'时间待核', held:'同课已选'};
  const state = radarWatchState(ui.scope);
  const watched = state.items;
  const epoch = radarWatchEpoch;
  const capturedAt = radarWatchDate(ui.capturedAt), previousAt = state.capturedAt;
  const older = capturedAt !== null && previousAt !== null && capturedAt < previousAt;
  const dateText = ms => new Date(ms).toLocaleString('zh-CN', {hour12:false});
  const seatText = left => left > 0 ? '余 '+left : left < 0 ? '超 '+(-left) : '已满';
  const rows = new Map();
  snapshot.items.forEach((item,index)=>{
    const key = radarWatchKey(item);
    if (!rows.has(key)) {
      rows.set(key,{item,index});
      return;
    }
    const first = rows.get(key)?.item;
    if (first && radarWatchCompareFields.some(k=>first[k] !== item[k])) {
      rows.set(key,null);
    }
  });
  const filterSnapshot = rows.size === snapshot.items.length ? snapshot :
    {items:[...rows.values()].filter(Boolean).map(row=>row.item)};
  const reports = new Map();
  const changedFields = (watch,item) => Object.keys(radarWatchFields).filter(k=>watch[k] !== item[k]);

  function compare(watch) {
    const row = rows.get(watch.key);
    if (!row) return {text:row === null ? '同班数据不一致' : '未在本表', kind:'caution', brief:row === null ? 'verify' : 'missing'};
    const fields = changedFields(watch,row.item);
    if (fields.length) return {text:'班次资料变化 · '+fields.map(k=>radarWatchFields[k]).join('、')+'待核', kind:'caution', brief:'verify'};
    const brief = radarWatchNotes(row.item);
    if (older) return {text:'表格时间早于上次对照', kind:'caution', brief};
    const last = watch.last;
    if (last === 'missing') return {text:'重新出现在本表', kind:'change', brief};
    if (last === 'verify') return {text:'本表资料与关注时一致', kind:'change', brief};
    if (last.left !== brief.left) {
      const opening = last.left <= 0 && brief.left > 0;
      const change = last.left+' → '+brief.left;
      return {text:(opening ? '新放位' : '余量变化')+' · '+change, kind:opening ? 'open' : 'change', brief};
    }
    if (['used','capacity'].some(k=>last[k] !== null && brief[k] !== null && last[k] !== brief[k])) {
      return {text:'人数或容量变化', kind:'change', brief};
    }
    if (last.state !== brief.state) return {text:'上课核对状态变化', kind:'change', brief};
    return {text:'与上次一致', kind:'same', brief};
  }

  for (const watch of watched) {
    const {brief,...report} = compare(watch);
    reports.set(watch.key,report);
    if (!older) watch.last = brief;
  }
  if (!older) state.capturedAt = capturedAt;

  const warnings = [
    !confirmed && '尚无本学期在修或代选记录。请先导入「已选课表」，再核对冲突。',
    implicit && '未标学期的班次按' + term + '核对。',
    outside && '已跳过其他学期的 ' + outside + ' 行。',
    older && '本表采集时间早于上次读表。请读取较新的表格再更新对照。',
  ].filter(Boolean);
  root.innerHTML =
    '<section class="radar"><div class="radar-info"><strong>' + h(term) + ' · 对照 ' + h(confirmed) +
    ' 门已选课</strong><span>表格快照 · 不自动刷新' + (capturedAt ? ' · 采集于 '+h(dateText(capturedAt)) : '') + '</span></div>' +
    (warnings.length ? msg(warnings.join(''),!confirmed ? 'caution' : '') : '') +
    (issues.length ? '<details class="radar-issues"><summary>' + h(issues.length) + ' 行需核对，已排除</summary>' +
      issues.slice(0,12).map(s=>'<div>'+h(s)+'</div>').join('') + '</details>' : '') +
    grid(field('优先班号或课号','radar-targets','','可填多个，按顺序用空格分开','maxlength="1000"') +
      field('关键词','radar-query','','例如 设计 -西校区','maxlength="150"')) +
    '<div class="radar-tools"><span id="radar-count" role="status"></span><div class="radar-filters">' +
    check('radar-watched','只看关注',false) + check('radar-free','只看有余且上课不冲突',false) + '</div></div>' +
    '<details class="radar-watch" open><summary>关注清单 <span class="radar-watch-count"></span></summary>' +
    '<div class="radar-watch-body"></div></details>' +
    '<div id="radar-results"></div><p class="sub">只对照本学期在修、代选课的上课时间，不含草案。考试、资格与最新余量请在学校页面确认。</p></section>';
  const find = name => root.querySelector('[name="'+name+'"]');
  const radar = root.querySelector('.radar');
  const list = root.querySelector('#radar-results');
  const watchBody = root.querySelector('.radar-watch-body');
  const watchCount = root.querySelector('.radar-watch-count');
  const countLabel = root.querySelector('#radar-count');
  let visible = 30;
  let lastTargets, lastQuery, filtered;
  let ranks;

  function followItems() {
    if (older || epoch !== radarWatchEpoch) return [];
    const hasSourceRows = SeatRadar.canFollow?.(snapshot);
    const eligible = [];
    for (const watch of watched) {
      const item = rows.get(watch.key)?.item;
      if (!item || (item.state !== 'clear' && item.state !== 'check') || changedFields(watch,item).length) continue;
      // 学校原表出现同班多行时，解析器可给出余量，但宿主无法唯一定位原行。
      if (hasSourceRows) {
        try { SeatRadar.followRows(snapshot,[item]); }
        catch { continue; }
      }
      eligible.push(item);
    }
    return eligible;
  }

  function watchButton(act,label,watch,index) {
    return b(act,label,'','small','data-radar-rank="'+h(index)+'" aria-label="'+h(label+' '+watch.section)+'"');
  }

  function renderWatch() {
    ranks = new Map(watched.map((watch,index)=>[watch.key,index]));
    watchCount.textContent = watched.length+' / '+radarWatchLimit;
    if (!watched.length) {
      watchBody.innerHTML = '<p class="radar-watch-hint">在班次旁点「关注」。下次读取同一范围的表格，可对照余量与班次变化。</p>';
      return;
    }
    const controls = watched.map((watch,index)=>{
      const report = reports.get(watch.key);
      const item = rows.get(watch.key)?.item;
      const current = item && !changedFields(watch,item).length;
      const review = current && item.state !== 'clear' && Object.hasOwn(labels,item.state) ? labels[item.state] : '';
      const detail = current && report.kind === 'same' ? seatText(item.left)+' · '+report.text : report.text;
      return '<li class="radar-watch-item" data-radar-rank="'+h(index)+'" tabindex="-1"><div class="radar-watch-row">' +
        '<div class="radar-watch-course"><strong>'+h(watch.name)+'</strong> <bdi>'+h(watch.section)+'</bdi>' +
        (review ? '<span class="radar-state seat-'+h(item.state)+'">'+h(review)+'</span>' : '') +
        '<span class="radar-change is-'+h(report.kind)+'">'+h(detail)+'</span></div>' +
        '<div class="radar-watch-actions">' +
        (index ? watchButton('radar-watch-first','设首选',watch,index) : '') +
        (index ? watchButton('radar-watch-up','上移',watch,index) : '') +
        (index+1 < watched.length ? watchButton('radar-watch-down','下移',watch,index) : '') +
        watchButton('radar-watch-remove','取消关注',watch,index) + '</div></div></li>';
    }).join('');
    const eligible = typeof ui.follow === 'function' ? followItems() : [];
    watchBody.innerHTML = '<p class="radar-watch-hint">首项为首选 · 仅本次打开有效' +
      (previousAt ? ' · 上次采集于 '+h(dateText(previousAt)) : '') + '</p>' +
      '<div class="radar-watch-tools">' +
      (eligible.length ? b('radar-follow','跟随教务页','','small tint') : '') +
      b('radar-watch-clear','清空关注','','small') + '</div>' +
      (eligible.length ? '<p class="radar-watch-hint">桌面端确认后才跟随。' +
        (eligible.some(item=>item.state === 'check') ? '时间待核的班次仅供参考。' : '')+'</p>' : '') +
      '<ol class="radar-watch-list">'+controls+'</ol>';
  }

  function card(x) {
    const key = radarWatchKey(x), index = rows.get(key).index, rank = ranks.get(key);
    const report = reports.get(key);
    const status = Object.hasOwn(labels,x.state) ? x.state : 'check';
    const colour = x.left <= 0 ? 'full' : status;
    const count = x.used != null && x.capacity != null ? x.used+' / '+x.capacity : '余量列';
    const meta = [x.teacher,x.campus].filter(Boolean).join(' · ');
    const label = rank === undefined ? '关注' : '取消关注';
    const disabled = rank === undefined && (watched.length >= radarWatchLimit || older || epoch !== radarWatchEpoch);
    return '<article class="radar-course seat-'+colour+'" data-radar-row="'+h(index)+'" tabindex="-1"><div class="radar-main"><div><strong>'+h(x.name)+'</strong>'+
      '<span class="radar-state seat-'+status+'">'+labels[status]+'</span>'+
      (rank === undefined ? '' : '<span class="radar-rank">'+(rank ? '关注 '+h(rank+1) : '首选')+'</span>')+'</div>'+
      '<p><bdi>'+h(x.section)+'</bdi>'+(meta ? '　'+h(meta) : '')+'</p>'+
      (x.time ? '<p class="radar-time">'+h(x.time)+'</p>' : '')+
      (x.detail ? '<p class="radar-detail seat-'+status+'">'+h(x.detail)+'</p>' : '')+
      (report && report.kind !== 'same' ? '<p class="radar-change is-'+h(report.kind)+'">'+h(report.text)+'</p>' : '')+
      '</div><div class="radar-numbers"><strong>'+h(seatText(x.left))+'</strong><small>'+h(count)+'</small>'+
      '<div class="radar-card-actions">'+b('radar-copy','复制班号','','small')+
      b('radar-watch',label,'',rank === undefined ? 'small' : 'small tint',
        'aria-label="'+h(label+' '+x.section)+'"'+(disabled ? ' disabled' : ''))+'</div></div></article>';
  }

  function render() {
    const targets = find('radar-targets').value, query = find('radar-query').value;
    if (targets !== lastTargets || query !== lastQuery) {
      filtered = SeatRadar.filter(filterSnapshot,targets,query);
      lastTargets = targets;
      lastQuery = query;
    }
    const onlyWatched = find('radar-watched').checked;
    const matches = onlyWatched ? filtered.filter(x=>ranks.has(radarWatchKey(x)))
      .sort((a,b)=>ranks.get(radarWatchKey(a))-ranks.get(radarWatchKey(b))) : filtered;
    const open = matches.filter(x=>x.left>0), free = open.filter(x=>x.state==='clear');
    const shown = find('radar-free').checked ? free : matches;
    countLabel.textContent = '匹配 '+matches.length+'　有余 '+open.length+'　不冲突且有余 '+free.length;
    list.innerHTML = shown.length ?
      shown.slice(0,visible).map(card).join('') +
        (shown.length>visible ? b('radar-more','显示更多（还剩 '+(shown.length-visible)+' 班）','','full') : '') :
      msg(onlyWatched ? '本表没有符合当前筛选的关注班次。' : '没有符合条件的班次。请检查筛选条件、学期和表格列。');
  }

  radar.addEventListener('input',()=>{visible=30;render();});
  radar.addEventListener('click',async event=>{
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const act = button.dataset.act;
    const focused = document.activeElement === button;
    const cardElement = button.closest('article');
    if (act === 'radar-more') {
      const next = visible;
      visible += 30;
      render();
      if (focused) list.children[next]?.focus();
      return;
    }
    if (act === 'radar-copy') {
      const text = cardElement.querySelector('bdi');
      try {
        await navigator.clipboard.writeText(text.textContent);
        button.textContent = '已复制';
      } catch {
        getSelection().selectAllChildren(text);
        toast('已选中班号，请按 Ctrl+C 复制');
      }
      return;
    }
    if (epoch !== radarWatchEpoch || button.disabled) return;
    if (act === 'radar-follow') {
      const eligible = followItems();
      if (eligible.length && typeof ui.follow === 'function') {
        try { await ui.follow(eligible); }
        catch { toast('无法打开跟随确认，请重试'); }
      }
      return;
    }
    const rowIndex = cardElement?.dataset.radarRow;
    let rank = Number(button.dataset.radarRank);
    if (act === 'radar-watch') {
      const item = snapshot.items[Number(rowIndex)], key = radarWatchKey(item);
      const existing = ranks.get(key);
      if (existing !== undefined) {
        watched.splice(existing,1);
        reports.delete(key);
      } else {
        if (older || watched.length >= radarWatchLimit || rows.get(key)?.item !== item) return;
        const {name,section,teacher,campus,time} = item;
        watched.push({key,name,section,teacher,campus,time,last:radarWatchNotes(item)});
        reports.set(key,{text:'已记录本表',kind:'same'});
      }
    } else if (act === 'radar-watch-clear') {
      watched.length = 0;
      reports.clear();
    } else if (act === 'radar-watch-remove') {
      const [removed] = watched.splice(rank,1);
      reports.delete(removed.key);
      rank = Math.min(rank,watched.length-1);
    } else if (act === 'radar-watch-first' || act === 'radar-watch-up' || act === 'radar-watch-down') {
      const [watch] = watched.splice(rank,1);
      rank = act === 'radar-watch-first' ? 0 : rank+(act === 'radar-watch-up' ? -1 : 1);
      watched.splice(rank,0,watch);
    } else {
      return;
    }
    renderWatch();
    render();
    // 只接回被本次操作替换的焦点，筛选框和外层控件保持原位。
    if (focused) {
      const replacement = rowIndex === undefined ? watchBody.querySelector('li[data-radar-rank="'+rank+'"]') :
        list.querySelector('article[data-radar-row="'+rowIndex+'"]');
      (replacement?.querySelector('[data-act="'+act+'"]:not(:disabled)') || replacement ||
        (rowIndex === undefined ? watchCount.parentElement : find('radar-watched'))).focus({preventScroll:true});
    }
  });
  radar.addEventListener('quill-radar-reset',()=>{
    watched.length = 0;
    reports.clear();
    renderWatch();
    render();
  });
  renderWatch();
  render();
}

showSeatRadar.reset = () => {
  radarWatchEpoch++;
  for (const state of radarWatchScopes.values()) {
    state.items.length = 0;
    state.capturedAt = null;
  }
  radarWatchScopes.clear();
  document.querySelectorAll('.radar').forEach(node=>node.dispatchEvent(new Event('quill-radar-reset')));
};
