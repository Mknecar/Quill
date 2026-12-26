/* 只在当前预览中保留筛选条件。关闭或切换表格时随节点一并释放。 */
function showSeatRadar(root, snapshot, ui) {
  'use strict';
  const {h, b, field, grid, check, toast, msg, term} = ui;
  const {confirmed, issues, implicit, outside} = snapshot;
  const labels = {clear:'上课不冲突', busy:'上课冲突', check:'时间待核', held:'同课已选'};
  const warnings = [
    !confirmed && '尚无本学期在修或代选记录。请先导入「已选课表」，再核对冲突。',
    implicit && '未标学期的班次按' + term + '核对。',
    outside && '已跳过其他学期的 ' + outside + ' 行。',
  ].filter(Boolean);
  root.innerHTML =
    '<section class="radar"><div class="radar-info"><strong>' + h(term) + ' · 对照 ' + confirmed +
    ' 门已选课</strong><span>仅本次表格 · 不自动刷新</span></div>' +
    (warnings.length ? msg(warnings.join(''),!confirmed ? 'caution' : '') : '') +
    (issues.length ? '<details class="radar-issues"><summary>' + issues.length + ' 行需核对，已排除</summary>' +
      issues.slice(0,12).map(s=>'<div>'+h(s)+'</div>').join('') + '</details>' : '') +
    grid(field('优先班号或课号','radar-targets','','可填多个，按顺序用空格分开','maxlength="1000"') +
      field('关键词','radar-query','','例如 设计 -西校区','maxlength="150"')) +
    '<div class="radar-tools"><span id="radar-count" role="status"></span>' +
    check('radar-free','只看有余且上课不冲突',false) + '</div>' +
    '<div id="radar-results"></div><p class="sub">只对照本学期在修、代选课的上课时间，不含草案。考试、资格与最新余量请在学校页面确认。</p></section>';
  const find = name => root.querySelector('[name="'+name+'"]');
  const list = root.querySelector('#radar-results');
  let visible = 30;
  function card(x) {
    const left = x.left > 0 ? '余 '+x.left : x.left < 0 ? '超 '+(-x.left) : '已满';
    const state = x.left <= 0 ? 'full' : x.state;
    const count = x.used != null && x.capacity != null ? x.used+' / '+x.capacity : '余量列';
    const meta = [x.teacher,x.campus].filter(Boolean).join(' · ');
    return '<article class="radar-course seat-'+state+'"><div class="radar-main"><div><strong>'+h(x.name)+'</strong>'+
      '<span class="radar-state seat-'+x.state+'">'+labels[x.state]+'</span></div>'+
      '<p><bdi>'+h(x.section)+'</bdi>'+(meta ? '　'+h(meta) : '')+'</p>'+
      (x.time ? '<p class="radar-time">'+h(x.time)+'</p>' : '')+
      (x.detail ? '<p class="radar-detail seat-'+x.state+'">'+h(x.detail)+'</p>' : '')+
      '</div><div class="radar-numbers"><strong>'+left+'</strong><small>'+count+'</small>'+
      b('radar-copy','复制班号','','small')+'</div></article>';
  }
  function render() {
    const filtered = SeatRadar.filter(snapshot,find('radar-targets').value,find('radar-query').value);
    const open = filtered.filter(x=>x.left>0), free = open.filter(x=>x.state==='clear');
    const shown = find('radar-free').checked ? free : filtered;
    root.querySelector('#radar-count').textContent =
      '匹配 '+filtered.length+'　有余 '+open.length+'　不冲突且有余 '+free.length;
    list.innerHTML = shown.length ?
      shown.slice(0,visible).map(card).join('') +
        (shown.length>visible ? b('radar-more','显示更多（还剩 '+(shown.length-visible)+' 班）','','full') : '') :
      msg('没有符合条件的班次。请检查筛选条件、学期和表格列。');
  }
  root.querySelector('.radar').addEventListener('input',()=>{visible=30;render();});
  list.addEventListener('click',async event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.dataset.act==='radar-more') { visible+=30;render();return; }
    if (button.dataset.act!=='radar-copy') return;
    const text=button.closest('article').querySelector('bdi');
    try {
      await navigator.clipboard.writeText(text.textContent);
      button.textContent='已复制';
    } catch {
      const selection=getSelection();
      selection.selectAllChildren(text);
      toast('已选中班号，请按 Ctrl+C 复制');
    }
  });
  render();
}
