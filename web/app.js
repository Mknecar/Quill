(() => {
  'use strict';
  const $ = (q) => document.querySelector(q),
    $$ = (q) => [...document.querySelectorAll(q)];
  const E = Engine,
    M = Model,
    F = Forecast,
    T = Tables,
    I = Art.icon;
  const KEY = 'quill.planner.public.v1',
    native = location.origin === 'https://quill-planner.invalid' && window.chrome?.webview;
  const R = Rules,
    A = Adapter;
  const h = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const num = (x) => (x == null ? '—' : h(E.round(x))),
    date = (v) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '尚未导入');
  const b = (a, text, icon = '', cls = '', attrs = '') =>
    '<button type="button" class="btn ' +
    cls +
    '" data-act="' +
    a +
    '" ' +
    attrs +
    '>' +
    (icon ? I(icon) : '') +
    h(text) +
    '</button>';
  const id = (c) => 'data-code="' + h(c.code) + '"',
    attr = (k, v) => 'data-' + k + '="' + h(v) + '"';
  const chip = (s, cls = '') => '<span class="chip ' + cls + '">' + h(s) + '</span>';
  const opt = (v, label, selected) =>
    '<option value="' +
    h(v) +
    '"' +
    (String(v) === String(selected) ? ' selected' : '') +
    '>' +
    h(label) +
    '</option>';
  const options = (obj, v) =>
    Object.entries(obj)
      .map(([k, s]) => opt(k, s, v))
      .join('');
  const termOpts = (p, t = p.term, full = false) =>
    Array.from({ length: p.count }, (_, i) =>
      opt(i + 1, E.termLabel(i + 1) + (full ? '  ·  ' + E.termNo(i + 1, p.year) : ''), t)
    ).join('');
  const msg = (s, cls = '') =>
    '<p class="note ' +
    cls +
    '">' +
    I(cls === 'caution' ? 'warn' : 'help', 16) +
    '<span>' +
    h(s) +
    '</span></p>';
  const iconButton = (a, s, k, attrs = '') =>
    b(a, '', k, 'icon-btn', attrs + ' title="' + h(s) + '" aria-label="' + h(s) + '"');
  const tabs = {
    plan: '学期选课',
    calendar: '我的课表',
    bid: '投分建议',
    school: '学校与规则',
    progress: '毕业进度',
    data: '本机资料',
    help: '使用指南',
  };
  const modal = $('#modal'),
    view = $('#view');
  let raw = null,
    corrupt = false,
    temporary = false,
    conflictTab = false,
    real = M.empty(),
    demo = false,
    db;
  try {
    raw = localStorage.getItem(KEY);
    if (raw !== null) {
      try {
        real = M.check(JSON.parse(raw));
      } catch {
        corrupt = true;
      }
    }
  } catch {
    temporary = true;
  }
  db = real;
  let tab = 'plan',
    filter = 'now',
    q = '',
    week = 0,
    page = 1,
    expanded = false,
    last = null,
    notifyTimer,
    importBook = null,
    matrix = null,
    preview = null,
    pending = null,
    edits = null,
    editContext = null;
  const course = (code) => db.courses.find((c) => c.code === code);
  const p = () => db.profile;
  const sectionLabel = (s) => [s.teacher, s.section].filter(Boolean).join(' · ') || '未定班';
  function toast(s) {
    const e = $('#notice');
    clearTimeout(notifyTimer);
    e.textContent = s;
    e.classList.add('show');
    notifyTimer = setTimeout(() => e.classList.remove('show'), 3500);
  }
  function fail(e) {
    const s = e?.message || '操作未完成，请核对资料';
    if (modal.open && $('#error')) {
      $('#error').textContent = s;
      $('#error').hidden = false;
      $('#error').scrollIntoView({ block: 'nearest' });
    } else toast(s);
  }
  function apply(next, text, opts = {}) {
    const value = M.check(next);
    if (opts.clear || opts.replace || ['term','count','year'].some(k=>db.profile[k]!==value.profile[k]) ||
        value.profile.school.url !== db.profile.school.url || value.profile.school.name !== db.profile.school.name)
      resetRadar();
    if (opts.clear || opts.replace || value.profile.school.url !== db.profile.school.url)
      portalUI.revoke(true);
    value.updated = new Date().toISOString();
    if (!demo) {
      M.assert(!corrupt || opts.replace, '原资料无法读取，请先到本机资料下载原文件并恢复');
      M.assert(!conflictTab || opts.replace, '另一个窗口已更新资料，请先重新载入');
      const writing = JSON.stringify(value);
      if (!temporary) {
        try {
          if (localStorage.getItem(KEY) !== raw && !opts.replace) {
            conflictTab = true;
            render();
            throw Error('检测到另一窗口已保存，请重新载入');
          }
          if (opts.clear) localStorage.removeItem(KEY);
          else localStorage.setItem(KEY, writing);
          raw = opts.clear ? null : writing;
        } catch (e) {
          if (conflictTab) throw e;
          throw Error('本机保存失败，请先备份并检查可用空间或浏览器存储权限');
        }
      }
      corrupt = false;
      conflictTab = false;
      real = value;
    }
    last = opts.clear || opts.replace || opts.navigation ? null : db;
    db = value;
    if (modal.open) modal.close();
    if (opts.tab) tab = opts.tab;
    if (opts.reset) resetView();
    render();
    if (text) toast(text);
  }
  const change = (fn, text, opts) => {
    const data = structuredClone(db);
    fn(data);
    apply(data, text, opts);
  };
  function resetView() {
    q = '';
    filter = 'now';
    page = 1;
    week = 0;
    expanded = false;
    window.scrollTo(0, 0);
  }
  function navigate(name) {
    tab = name;
    resetView();
    render();
    view.focus({ preventScroll: true });
  }
  function dialog(title, body, actions = '', wide = false, sub = '') {
    modal.className = wide ? 'wide' : '';
    modal.innerHTML =
      '<div class="modal-head"><div><h2 id="dialog-title">' +
      h(title) +
      '</h2>' +
      (sub ? '<p>' + h(sub) + '</p>' : '') +
      '</div>' +
      iconButton('close', '关闭', 'close') +
      '</div><div class="modal-body">' +
      body +
      '<div id="error" role="alert" hidden></div></div>' +
      (actions ? '<div class="modal-actions">' + actions + '</div>' : '');
    if (!modal.open) modal.showModal();
    $('.modal-body').scrollTop = 0;
  }
  const cancel = b('close', '取消');
  function confirmAction(title, body, fn, button = '确认', danger = false) {
    pending = fn;
    dialog(title, body, cancel + b('confirm', button, '', danger ? 'danger' : 'primary'));
  }
  // 更新设置与选课资料分开保存。仅桌面宿主发来就绪消息后启用。
  const updateKey = 'quill.public.update.v1';
  let locations = null;
  let updateReady = false, updateAuto = true, updateNext = 0, updateHidden = false;
  let updateInfo = { status: 'ready', version: '' };
  function saveUpdate() {
    try { localStorage.setItem(updateKey, JSON.stringify({ auto: updateAuto, next: updateInfo.version ? 0 : updateNext })); }
    catch { toast('更新偏好本次有效，未能保存'); }
  }
  function checkWhenDue() {
    if (updateReady && updateAuto && Date.now() >= updateNext &&
        !['checking','downloading'].includes(updateInfo.status))
      native.postMessage('quill-check');
  }
  function updateBanner() {
    if (!updateReady || updateHidden || !updateInfo.version) return '';
    const busy = ['checking','downloading'].includes(updateInfo.status);
    const label = updateInfo.status === 'saved' ? '已下载并校验，请备份后退出旧版再升级' :
      updateInfo.status === 'failed' ? '下载或校验失败，请检查网络和保存位置' :
      busy ? '正在处理…' : '有新版可用';
    return '<div class="notice-bar">Quill ' + h(updateInfo.version) + ' · ' + label +
      (!busy && updateInfo.status !== 'saved' ? b('quill-download','下载更新','download','link') : '') +
      b('quill-hide','稍后','','link') + '</div>';
  }
  let closeMode = '';
  function updateControls() {
    if (!updateReady) return '';
    const status = { ready:'', checking:'正在检查…', current:'已是最新正式版', error:'暂时无法检查，请稍后重试',
      available:'发现新版 ' + updateInfo.version, downloading:'正在下载…', saved:'文件已校验并保存',
      failed:'下载或校验失败，请检查网络或保存目录' }[updateInfo.status];
    const mode = closeMode === 'tray' ? '收起到托盘' : closeMode === 'exit' ? '完全退出' : '首次关闭时询问';
    return '<section class="card pad gap"><h2>关闭方式</h2><p class="text">主窗口 × · ' + mode +
      '。收起后双击桌面图标恢复。保留教务窗口也会保留授权，共用电脑请完全退出。</p>' +
      b('quill-close-mode','更改关闭方式','','tint') +
      '</section><section class="card pad gap"><h2>软件更新</h2><p class="text">' +
      (updateAuto ? '每天自动检查一次' : '已关闭自动检查') +
      ' · 只查询 GitHub 公开版本，不上传课程。下载前由你确认。</p><div class="row wrap compact">' +
      b('quill-check','检查更新','','tint') + b('quill-toggle',updateAuto?'关闭自动检查':'启用自动检查','','ghost') +
      '<span role="status">' + h(status) + '</span></div></section>';
  }
  function paintUpdate() {
    const banner = $('#version-banner'), controls = $('#version-controls');
    if (banner) banner.innerHTML = updateBanner();
    if (controls) controls.innerHTML = updateControls();
  }
  if (native) native.addEventListener('message', evt => {
    const info = evt.data;
    if (info?.type === 'quill-close-mode') {
      closeMode = info.mode;
      paintUpdate();
      return;
    }
    if (info?.type === 'quill-locations') {
      locations = info;
      const panel = $('#local-paths');
      if (panel) panel.innerHTML = localPaths();
      return;
    }
    if (info?.type !== 'quill-update') return;
    if (info.status === 'ready') {
      if (updateReady) return;
      updateReady = true;
      try {
        const old = JSON.parse(localStorage.getItem(updateKey));
        updateAuto = old?.auto !== false;
        if (Number.isFinite(old?.next)) updateNext = Math.min(old.next, Date.now()+86400000);
      } catch {}
      setInterval(checkWhenDue, 3600000);
      checkWhenDue();
    } else {
      const previousVersion = updateInfo.version;
      updateInfo = info;
      if (info.status === 'current' || info.status === 'available') {
        if (info.version && info.version !== previousVersion) updateHidden = false;
        updateNext = Date.now() + 86400000;
        saveUpdate();
      }
      if (info.status === 'error') updateNext = Date.now() + 3600000;
      if (info.status === 'failed' || info.status === 'saved') updateHidden = false;
    }
    paintUpdate();
  });
  function render() {
    tabs.bid = R.get(p()).platforms.some(R.isBid) ? '投分建议' : '选课安排';
    const nav = (k) =>
      '<button type="button" data-act="nav" data-tab="' +
      k +
      '" ' +
      (tab === k ? 'aria-current="page"' : '') +
      '>' +
      I(k, 19) +
      '<span>' +
      tabs[k] +
      '</span></button>';
    $('#side').innerHTML =
      '<div class="brand"><img src="mark.svg" alt=""><strong>Quill</strong></div><nav aria-label="主导航">' +
      ['plan', 'calendar', 'bid', 'progress'].map(nav).join('') +
      '<hr>' +
      ['school', 'data', 'help'].map(nav).join('') +
      '</nav><div class="sidebar-foot">' +
      '<button type="button" class="profile" data-act="profile">' +
      I('settings', 19) +
      '<span><strong>' +
      h(p().major || '规划设置') +
      '</strong><small>' +
      p().year +
      ' 级 · ' +
      p().count +
      ' 学期</small></span>' +
      I('next', 14) +
      '</button></div>';
    $('#top').innerHTML =
      '<div class="term-control">' +
      I('calendar') +
      '<select aria-label="规划学期" id="term">' +
      termOpts(p(), p().term, true) +
      '</select>' +
      I('down', 15) +
      '</div><div class="row top-actions">' +
      (demo
        ? b('exit-demo', '退出示例', 'exit', 'ghost')
        : '<span class="save-info">' +
          I('lock', 14) +
          (temporary ? '临时模式' : corrupt ? '资料异常' : db.updated ? '已保存到本机' : '仅保存在本机') +
          '</span>') +
      (last ? iconButton('undo', '撤销上次编辑', 'undo') : '') +
      b('portal', portalUI.active() ? '返回教务' : '打开教务', 'school', 'ghost') +
      b('import', '导入课程', 'import', 'primary') +
      '</div>';
    $('#banner').innerHTML =
      '<div id="version-banner">' + updateBanner() + '</div>' +
      portalUI.banner() +
      (demo
        ? '<div class="notice-bar">示例模式 · 全部资料均为虚构，退出后清空。' +
          b('exit-demo', '返回我的资料', 'exit', 'link') +
          '</div>'
        : '') +
      (conflictTab || corrupt || temporary
        ? '<div class="notice-bar alert">' +
          (conflictTab
            ? '另一个窗口刚保存了更新。' + b('reload', '重新载入', '', 'link')
            : corrupt
              ? '原资料暂时无法读取，已暂停保存。' + b('raw', '下载原文件', 'download', 'link')
              : '本次无法使用浏览器存储，关闭前请导出备份。') +
          '</div>'
        : '');
    view.innerHTML = { plan, calendar, bid, progress, school: portalUI.page, data, help }[tab]();
    document.title = tabs[tab] + ' · Quill' + (demo ? '（示例）' : '');
  }
  const title = (name, sub, actions = '') =>
    '<div class="page-head"><div><h1>' +
    h(name) +
    '</h1><p>' +
    h(sub) +
    '</p></div><div class="row wrap">' +
    actions +
    '</div></div>';
  const noData = (name, tip, icon = 'blank', actions = '') =>
    '<div class="empty">' +
    I(icon, 34) +
    '<h3>' +
    h(name) +
    '</h3><p>' +
    h(tip) +
    '</p><div class="row wrap center">' +
    actions +
    '</div></div>';
  const go = (k, label, cls = 'link') => b('nav', label, '', cls, attr('tab', k));
  function home() {
    const tile = (act, k, title, desc, extra = '') =>
      '<button class="entry" type="button" data-act="' +
      act +
      '" ' +
      extra +
      '><span class="tile-icon">' +
      I(k, 22) +
      '</span><span><strong>' +
      h(title) +
      '</strong><small>' +
      h(desc) +
      '</small></span>' +
      I('next', 16) +
      '</button>';
    return (
      '<div class="welcome"><section class="hero"><div class="hero-copy"><div class="eyebrow"><span></span>首次使用</div><h1>排好下一学期的课</h1><p>导入自己的培养方案和开课表，看看还缺哪些学分，哪些课会撞时间。</p><div class="row wrap">' +
      b('import', '导入我的课程', 'import', 'primary large') +
      b('demo', '体验示例', 'eye', 'large') +
      b('radar', '余量雷达', 'search', 'large') +
      '</div></div>' +
      Art.hero +
      '</section>' +
      '<div class="heading"><h2>从这里开始</h2>' +
      go('help', '查看使用指南') +
      '</div><section class="entries">' +
      tile(
        'nav',
        'settings',
        '设置学校与规则',
        p().school.name || '平台、预算和选课方式',
        attr('tab', 'school')
      ) +
      tile('portal', 'school', '从教务获取资料', native ? '授权后读取当前页表格' : '打开网站，自行复制表格') +
      tile('new', 'add', '手动添加课程', '只填一门也能开始') +
      '</section>' +
      '<div class="intro-foot">' +
      I('lock', 15) +
      '<span>资料保存在当前设备。换电脑前，请到「本机资料」导出备份。</span>' +
      b('restore', '从备份恢复', '', 'link') +
      '</div></div>'
    );
  }
  const sortRank = (c) =>
    M.closed(c) || c.status === 'omit'
      ? 20
      : c.pick
        ? -2
        : c.type === '必修'
          ? 0
          : c.type === '限选'
            ? 1
            : c.type === '选修'
              ? 2
              : 3;
  function listContent() {
    const t = p().term,
      query = E.normalized(q),
      filters = {
        now: (x) => M.visible(x, t),
        todo: (x) => M.visible(x, t) && !M.closed(x) && x.status !== 'omit' && !x.pick,
        chosen: (x) => M.active(x, t),
        must: (x) => x.type === '必修' && !M.closed(x),
        done: (x) => x.status === 'done',
        all: () => true,
      };
    const all = db.courses
      .filter(
        (c) =>
          filters[filter](c) &&
          (!query ||
            E.normalized(
              [c.name, c.code, c.group, ...c.sections.flatMap((s) => [s.teacher, s.section])].join(' ')
            ).includes(query))
      )
      .sort((a, b) => sortRank(a) - sortRank(b));
    const total = Math.max(1, Math.ceil(all.length / 35));
    page = Math.min(page, total);
    const pageLinks =
      total <= 1
        ? ''
        : '<div class="pager">' +
          b('prev', '上一页', '', 'small', page <= 1 ? 'disabled' : '') +
          page +
          ' / ' +
          total +
          b('next', '下一页', '', 'small', page >= total ? 'disabled' : '') +
          '</div>';
    return (
      '<div class="result-count">' +
      all.length +
      ' 门课程' +
      (filter === 'now' ? ' · 计划学期、开课记录及学期待核项' : '') +
      '</div>' +
      (all
        .slice(35 * (page - 1), 35 * page)
        .map((c) => {
          const s = M.picked(c),
            options = M.options(c, t),
            picked = s?.term === t,
            closed = M.closed(c) || c.status === 'omit';
          const status =
            closed || (c.status === 'failed' && !s)
              ? M.STATUS[c.status]
              : picked
                ? '已加草案'
                : s
                  ? E.termLabel(s.term) + '拟选'
                  : options.length
                    ? options.length + ' 个班'
                    : c.terms.includes(t)
                      ? '计划学期'
                      : !c.terms.length
                        ? '学期待核'
                        : '其他学期';
          const sub = [
            c.code,
            c.group,
            c.terms.length ? c.terms.map(E.termLabel).join(' / ') : '计划学期待核',
          ]
            .filter(Boolean)
            .join(' · ');
          const detail = picked
            ? [s.teacher, s.section, s.pool ? R.label(s.pool) : '', s.time].filter(Boolean).join(' · ')
            : options.length
              ? [...new Set(options.map((v) => v.teacher).filter(Boolean))].slice(0, 4).join('、')
              : '';
          return (
            '<article class="course ' +
            (closed ? 'muted-course' : '') +
            (picked && !closed ? ' selected' : '') +
            '"><div class="course-main"><div class="row wrap compact"><button type="button" data-act="detail" ' +
            id(c) +
            ' class="course-name">' +
            h(c.name) +
            '</button>' +
            chip(c.type, c.type === '必修' ? 'main-chip' : '') +
            chip(status, picked && !closed ? 'good' : '') +
            '</div><p>' +
            h(sub) +
            '</p>' +
            (detail ? '<p class="teacher">' + h(detail) + '</p>' : '') +
            '</div>' +
            '<div class="credit"><b>' +
            num(c.credit) +
            '</b> 学分</div><div class="row compact course-actions">' +
            (closed
              ? b('detail', '查看', '', 'small', id(c))
              : picked
                ? b('unpick', '移出', '', 'small', id(c))
                : b('detail', s ? '调整' : options.length ? '选班' : '规划', '', 'small tint', id(c))) +
            iconButton('edit', '编辑课程', 'edit', id(c)) +
            '</div></article>'
          );
        })
        .join('') ||
        noData(
          '没有匹配的课',
          '可以切换学期，或在全部课程中查看。',
          'search',
          b('all', '显示全部课程', '', 'small')
        )) +
      pageLinks
    );
  }
  function plan() {
    if (!db.courses.length) return home();
    const t = p().term,
      a = M.schedule(db),
      r = E.inspect(a, p().limit ?? Infinity),
      g = M.progress(db),
      recommend = M.suggest(db);
    return (
      title(
        tabs.plan,
        (p().major ? p().major + ' · ' : '') + E.termLabel(t) + ' · ' + db.courses.length + ' 门已录入',
        b('radar', '余量雷达', 'search', 'tint') + b('suggest', '按学分找课', 'settings') + b('new', '添加课程', 'add')
      ) +
      '<div class="main-layout"><section class="card list"><div class="filters"><div class="search">' +
      I('search', 17) +
      '<input id="query" type="search" autocomplete="off" placeholder="课程、老师、代码" aria-label="搜索课程" value="' +
      h(q) +
      '"></div><select id="filter" aria-label="筛选范围">' +
      options(
        {
          now: '本学期',
          todo: '本期未选',
          chosen: '本期课表',
          must: '全部未修必修',
          done: '全部已修',
          all: '全部课程',
        },
        filter
      ) +
      '</select></div><div id="course-list">' +
      listContent() +
      '</div></section>' +
      '<div class="rail"><section class="card pad"><div class="heading"><h2>本期课表</h2>' +
      go('calendar', '查看') +
      '</div><div class="big-stat">' +
      a.length +
      '<span> 门</span> <i></i> ' +
      num(r.credit) +
      '<span> 学分</span></div>' +
      (r.over ? msg('已超过学期目标 ' + p().limit + ' 学分', 'caution') : '') +
      (r.missingCredit.length ? msg(r.missingCredit.length + ' 门学分待核', 'caution') : '') +
      (a.length
        ? '<div class="mini-list">' +
          a
            .map(
              (c) =>
                '<button data-act="detail" ' +
                id(c) +
                '><span>' +
                h(c.name) +
                '</span><small>' +
                h(c.confirmed ? M.STATUS[c.status] : c.pool || '待分平台') +
                '</small></button>'
            )
            .join('') +
          '</div>'
        : '<p class="sub">点课程名选班，加入后在这里核对。</p>') +
      (r.collisions.length
        ? msg((r.capped ? '至少 ' : '') + r.collisions.length + ' 处时间冲突', 'caution')
        : r.unknownTime.length
          ? msg(r.unknownTime.length + ' 门上课时间待核')
          : '') +
      go('bid', '查看' + tabs.bid, 'primary full') +
      '</section>' +
      '<section class="card pad"><div class="heading"><h2>毕业进度</h2>' +
      go('progress', '详情') +
      '</div>' +
      bar(g.done, g.goal) +
      '<p class="sub">已修 ' +
      g.done +
      ' 学分 · ' +
      (g.remain == null ? '未设置目标' : '还差 ' + g.remain + ' 学分') +
      '</p>' +
      '<p class="sub">本期有 ' +
      recommend.must.length +
      ' 门必修待安排</p>' +
      b('suggest', '查看建议', 'next', 'link') +
      '</section></div></div>'
    );
  }

  function calendar() {
    const a = M.schedule(db),
      c = E.inspect(a),
      days = '一二三四五六日',
      grid = new Map();
    if (!a.length)
      return (
        title(tabs.calendar, E.termLabel(p().term)) +
        noData(
          '本学期的课表还是空的',
          '加入选课草案、导入已选课表，或切换到其他学期。',
          'calendar',
          go('plan', '去选课', 'primary')
        )
      );
    let end = 10;
    for (const [idx, r] of a.entries())
      for (const s of E.prepare(r).slots) {
        if (week && !(s.mask & (1 << (week - 1)))) continue;
        end = Math.max(end, s.b);
        for (let k = s.a; k <= s.b; k++) {
          const key = k + ':' + s.day;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push({ r, s, idx, k });
        }
      }
    const card = ({ r, s, idx, k }) =>
      '<button type="button" class="slot color' +
      (idx % 5) +
      (s.a === k ? ' start' : '') +
      (s.b === k ? ' end' : '') +
      '" data-act="detail" ' +
      id(r) +
      ' title="' +
      h([r.name, r.teacher, r.place, s.range].filter(Boolean).join(' · ')) +
      '">' +
      h(s.a === k ? r.name : k === s.a + 1 ? r.place || r.teacher || r.name : k === s.a + 2 ? s.range : '·') +
      '</button>';
    let html =
      '<div class="table-wrap"><table class="week-table"><thead><tr><th>节</th>' +
      Array.from(days, (x) => '<th>周' + x + '</th>').join('') +
      '</tr></thead><tbody>';
    for (let k = 1; k <= end; k++) {
      html += '<tr><th>' + k + '</th>';
      for (let d = 1; d <= 7; d++)
        html += '<td>' + (grid.get(k + ':' + d) || []).map(card).join('') + '</td>';
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    return (
      title(
        tabs.calendar,
        E.termLabel(p().term) + ' · ' + a.length + ' 门课 · 已知 ' + num(c.credit) + ' 学分',
        '<select id="week" aria-label="周次">' +
          opt(0, '全部周次', week) +
          Array.from({ length: 30 }, (_, i) => opt(i + 1, '第 ' + (i + 1) + ' 周', week)).join('') +
          '</select>' +
          b('avoid', '比较换班', 'settings') +
          b('calendar-csv', '导出课表', 'download')
      ) +
      (c.collisions.length
        ? msg(
            '全学期' +
              (c.capped ? '至少有 ' : '有 ') +
              c.collisions.length +
              ' 处冲突。' +
              c.collisions
                .slice(0, 5)
                .map((x) => x.left + ' 与 ' + x.right + '（' + x.kind + ' ' + x.label + '）')
                .join('、'),
            'caution'
          )
        : '') +
      (c.unknownTime.length || c.unknownExam.length
        ? msg(
            '全学期还有 ' +
              c.unknownTime.length +
              ' 门上课时间、' +
              c.unknownExam.length +
              ' 门考试安排待核。缺资料的部分无法排除冲突。'
          )
        : '') +
      '<section class="card">' +
      html +
      '</section><section class="card pad gap"><h2>班次与考试</h2>' +
      a
        .map((r) =>
          line(
            r.name,
            [r.teacher, r.place, r.time || '上课时间待核', '考试 ' + (r.exam || '待定')]
              .filter(Boolean)
              .join(' · '),
            b('detail', '查看', '', 'small', id(r))
          )
        )
        .join('') +
      '</section>'
    );
  }
  function line(name, sub, actions = '', cls = '') {
    return (
      '<div class="line ' +
      cls +
      '"><div class="grow"><strong>' +
      h(name) +
      '</strong>' +
      (sub ? '<p>' + h(sub) + '</p>' : '') +
      '</div><div class="row wrap compact">' +
      actions +
      '</div></div>'
    );
  }
  const bar = (a, n) =>
    '<div class="bar"><i style="width:' + Math.min(100, n ? (100 * a) / n : 0) + '%"></i></div>';
  const editBid = (r) => b('class-edit', '调整', '', 'small', id(r) + ' ' + attr('key', M.sk(r)));
  function reviewStrip(check) {
    const parts = [
      [check.pending.length, '必修待核'],
      [check.risk.length, '未超参考线'],
      [check.unknown.length, '缺历史'],
      [check.collisions.length, '时间冲突'],
      [check.missing.length + check.problems.length, '平台待核'],
      [check.unknownTime.length, '上课时间不全'],
    ];
    const flags = parts.filter(([n]) => n).map(([n, label]) => label + ' ' + n);
    const status = flags.length ? flags.join('　·　') : '未发现明显冲突，请继续核对考试时间和选课资格';
    const stamp = db.verified?.classes || db.verified?.current;
    return '<section class="card check-strip"><div class="grow"><strong>' + h(status) + '</strong><p>' +
      h(stamp ? '班次资料上次导入于 ' + date(stamp) : '按本机草案检查') +
      '，名额与资格以学校页面为准。</p></div>' +
      b('review-plan', '检查与备选班', 'check', 'tint') + '</section>';
  }
  function checkPlan() {
    const result = M.review(db);
    const details = (r, text = '看班次') => b('detail', text, '', 'small', id(r));
    const show = (title, rows) => rows ? '<h3>' + h(title) + '</h3>' + rows : '';
    const issues = result.problems.map(x => msg(x, 'caution')).join('') +
      result.missing.map(r => line(r.name, '未确定平台', details(r, '核对'))).join('') +
      result.collisions.slice(0, 12).map(x =>
        line(x.left + ' × ' + x.right, x.kind + '冲突 · ' + x.label)).join('') +
      (result.collisions.length > 12 ? msg('只列前 12 处冲突，完整情况请看「我的课表」。') : '') +
      (result.over ? msg('本学期合计 ' + result.credit + ' 学分，高于你的目标 ' + p().limit + ' 学分。', 'caution') : '');
    const pending = result.pending.map(c =>
      line(c.name, M.options(c, p().term).length ? '本期有班，未加入草案' : '计划列在本期，尚缺本期班次', details(c))).join('');
    const occupied = result.all;
    const risk = [...result.risk, ...result.unknown];
    const affected = risk.map((r, i) => {
      const issue = r.forecast.unpriced ? '无可用参考，只预留 ' + r.points + ' 分' :
        r.points + ' 分' + (r.margin === 0 ? '正好压线' : '，还差 ' + -r.margin + ' 分才压线') + '，同分仍可能落选';
      const alt = i < 16 && occupied.length <= 50 ? M.backup(db, r, occupied) : null;
      return line(r.name, issue + (alt ? '。可比较 ' + sectionLabel(alt) + '，参考 ' + F.protectLine(alt) +
        ' 分' + (E.prepare(alt).missingExam ? '，考试待核' : '') : ''),
        (alt ? b('preview-backup', '预览备选', '', 'small tint', id(r) + ' ' + attr('key', M.sk(alt))) : '') +
        details(r));
    }).join('');
    const stress = result.groups.filter(g => g.items?.some(r => E.validPoint(r.forecastMin))).map(g => {
      const cases = E.pressure(g.items.map(r => ({ ...r, min: r.forecastMin })), g.budget);
      return '<tr><th scope="row">' + h(g.pool === '合计' ? '共用预算' : R.label(g.pool)) +
        '</th>' + cases.map(v => '<td>' + v.protectedCount + ' / ' + v.known + '</td>').join('') + '</tr>';
    }).join('');
    const unknown = [
      [result.unknownTime, '上课时间不全'],
      [result.unknownExam, '考试时间不全'],
      [result.missingCredit, '学分不全'],
    ].filter(([rows]) => rows.length).map(([rows, label]) => line(label, rows.map(r => r.name).join('、'))).join('');
    const info = show('先处理规则与冲突', issues) + show('必修待核', pending) + show('可能落选', affected);
    dialog('检查与备选班', '<div class="plan-check">' +
      (info || msg('当前草案未发现明显风险。仍需核对本轮名额、报名条件和截止时间。')) +
      (affected ? msg('仅比较同课程、同平台且按当前分数能严格超过参考线的班次。不会自动换班。') : '') +
      show('现有分数能留多少余量', stress ? '<table class="margin-check"><thead><tr>' +
        '<th scope="col">平台</th><th scope="col">高出 ≥1 分</th><th scope="col">≥3 分</th><th scope="col">≥5 分</th>' +
        '</tr></thead><tbody>' + stress + '</tbody></table>' +
        msg('表中为达到余量的门数 / 有参考线的门数。不能据此推算中选率。') : '') +
      show('还要对照学校页面', unknown) + '</div>',
      b('close', '返回草案', '', 'primary'), true, '只读本机资料 · 预览后仍需你确认');
  }
  function previewBackup(c, key) {
    const result = M.review(db), current = result.items.find(x => x.code === c.code);
    const alt = M.backup(db, current, result.all);
    M.assert(alt && M.sk(alt) === key, '备选班已经变化，请重新检查');
    reviewEdits([{ id: c.code, r: alt }], '原班为 ' + sectionLabel(current) + '，原建议 ' +
      current.points + ' 分。新班参考 ' + F.protectLine(alt) + ' 分。新建议会按整组预算重算。');
  }
  function replayCourse(c) {
    const r = M.bids(db, false).groups.flatMap(g => g.items || []).find(x => x.code === c.code);
    M.assert(r, '该课已不在投分列表，请重新检查');
    const out = F.replay(r, r.evidence);
    const intro = out.chronological ? '用早年同学期记录预测 ' + out.last + ' 学年同期。' :
      '同一期数据按班留出，同班重复记录一起遮住。';
    const content = out.reason ? msg(out.reason) :
      msg(intro + '每次都不看被测班的最低分和中选人数。') +
      line('平均相差 ' + out.mae.toFixed(2) + ' 分', out.n + ' 班里，' + out.within + ' 班的误差在 1 分内。') +
      line('误差在 10% 以内 ' + out.within10 + ' / ' + out.n + ' 班',
        (out.positive ? '其中非零门槛 ' + out.positiveHits + ' / ' + out.positive + ' 班。' :
          '这些班次的实际门槛都是零。') + '实际门槛为零时要估成零才达标。') +
      (out.predictedZero ? line('估成零分的 ' + out.predictedZero + ' 班',
        '其中 ' + out.falseZero + ' 班实际要分。预测为零也可能落选。') : '') +
      line('低估 ' + out.under + ' 班', '最大低估 ' + out.maxUnder + ' 分。') +
      msg('试算只评估历史中心预测，未纳入新学期容量、其他人的出价或本轮总预算。结果不能当作录取率。');
    dialog('历史预测误差', content, b('close', '返回', '', 'primary'), false, c.name);
  }
  function bid() {
    const res = M.review(db, M.bids(db)),
      rules = R.get(p()),
      hasPoints = rules.platforms.some(R.isBid);
    const draft = res.all.filter((r) => !r.confirmed);
    const groups = res.groups
      .map((g) => {
        const header = g.pool === '合计' ? '共用预算' : R.label(g.pool);
        const info = g.error
          ? '请调整规则或草案'
          : '已用 ' + g.used + ' / ' + g.budget + ' 分 · 余 ' + g.left + ' 分';
        let body =
          '<div class="heading"><h2>' +
          h(header) +
          '</h2><strong>' +
          h(info) +
          '</strong></div>' +
          bar(g.used || 0, g.budget);
        body +=
          '<div class="rule-caps">' +
          g.policies
            .map((x) =>
              chip(
                [
                  R.label(x.name),
                  '每门 ' + x.floor + '–' + x.cap,
                  '步长 ' + x.step,
                  x.limit ? '限报 ' + x.limit + ' 门' : '',
                  x.credits ? '限 ' + x.credits + ' 学分' : '',
                  x.full ? '必须用完' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              )
            )
            .join('') +
          '</div>';
        for (const x of g.policies) if (x.note) body += msg(x.name + ' · ' + x.note);
        if (g.error)
          body +=
            msg(g.error, 'caution') +
            g.list
              .map((r) => line(r.name, E.present(r.lock) ? '锁定 ' + r.lock + ' 分' : '未锁定', editBid(r)))
              .join('');
        else {
          if (g.approximate) body += msg('总分或组合数量较大，采用近似分配。分数已核对上下限、锁分和步长。');
          const missing = g.items.filter((r) => r.forecast.unpriced);
          if (missing.length) body += msg(missing.length + ' 门缺少可用历史线，分数仅为预算预留。');
          if (g.items.some(r => r.provisional))
            body += msg('还有必修或平台待核，缺历史的班只做初步预留。补齐班次后会重新分配。');
          if (g.summary.impossible.length)
            body += msg(
              g.summary.impossible.map((r) => r.name).join('、') + ' 受上限或锁分限制，可能无法高于参考线。',
              'caution'
            );
          if (g.summary.short)
            body += msg(
              '按各平台的目标加分、锁分和最低预留估算，还差 ' +
                g.summary.short +
                ' 分。' +
                (g.fallback?.answer ? '可查看换班或推迟方案。' : '请调整草案或锁分。'),
              'caution'
            );
          if (g.fallback?.answer)
            body += b('fallback', '查看调整方案', 'settings', 'tint', attr('pool', g.pool));
          body +=
            '<div class="bid-list">' +
            g.items
              .map((r) => {
                const f = r.forecast,
                  m = f.unpriced
                    ? '缺历史数据'
                    : f.kind + ' · 预测 ' + f.central + ' 分' +
                      (r.forecastMin !== f.central ? ' · 分配参考 ' + r.forecastMin + ' 分' : '') +
                      (E.validPoint(r.enteredMin) ? '' : ' · 情景 ' + f.low + '–' + f.high) +
                      (f.method === 'wide' ? ' · 同师两条记录差异大，按中点估计' :
                       f.method === 'zero' ? ' · 同师历史均为零，仍可能同分' : '');
                const diff =
                  r.margin == null
                    ? '仅预留'
                    : r.margin === 0
                      ? '同分有风险'
                      : r.margin < 0
                        ? '低于参考 ' + -r.margin + ' 分'
                        : '高于参考 ' + r.margin + ' 分';
                return (
                  '<div class="bid-entry"><div class="grow"><div class="row wrap compact"><strong>' +
                  h(r.name) +
                  '</strong>' +
                  chip(r.windowPolicy.label) +
                  (g.pool === '合计' ? chip(R.label(r.pool)) : '') +
                  (r.pref !== 'normal' ? chip(M.PREF[r.pref], 'main-chip') : '') +
                  (E.present(r.lock) ? chip('已锁定') : '') +
                  '</div><p>' +
                  h([r.teacher, r.section, m, r.referenceWarning].filter(Boolean).join(' · ')) +
                  '</p>' + bidEvidence(r) + '</div><div class="points"><strong>' +
                  r.points +
                  ' <small>分</small></strong><small class="' +
                  (r.margin !== null && r.margin <= 0 ? 'warn-text' : '') +
                  '">' +
                  h(diff) +
                  '</small></div>' +
                  editBid(r) +
                  '</div>'
                );
              })
              .join('') +
            '</div>';
        }
        return '<section class="card pad gap">' + body + '</section>';
      })
      .join('');
    const other = res.other
      .map((g) => {
        const method = g.policy.method,
          rank = method === 'rank';
        const metadata = [
          g.policy.limit ? '限报 ' + g.policy.limit + ' 门' : '',
          g.policy.credits ? '最多 ' + g.policy.credits + ' 学分' : '',
          g.policy.note,
        ]
          .filter(Boolean)
          .join(' · ');
        const rows = g.list.map((r) => {
          const order = r.suggestedOrder;
          const caption = rank
            ? r.order
              ? '第 ' + order + ' 志愿'
              : '建议第 ' + order + ' 志愿'
            : method === 'lottery'
              ? '等待抽签'
              : method === 'first'
                ? '到点提交'
                : '自行核对';
          return line(
            r.name,
            [r.teacher, r.section, r.time].filter(Boolean).join(' · '),
            chip(caption, 'good') + editBid(r)
          );
        });
        return (
          '<section class="card pad gap"><div class="heading"><h2>' +
          h(R.label(g.pool)) +
          ' · ' +
          h(R.METHODS[method]) +
          '</h2>' +
          chip('无需投分', 'good') +
          '</div>' +
          '<p class="text">' +
          h(R.STEPS[method]) +
          '</p>' +
          (metadata ? '<p class="sub">' + h(metadata) + '</p>' : '') +
          g.problems.map((x) => msg(x, 'caution')).join('') +
          rows.join('') +
          '</section>'
        );
      })
      .join('');
    return (
      title(
        hasPoints ? '投分建议' : '选课安排',
        R.summary(p()) + (hasPoints ? ' · ' + M.MODES[p().mode] + '策略' : ''),
        b('rules-editor', '修改规则', 'settings') +
          (hasPoints ? b('import-history', '导入历史', 'import') : '') +
          (groups || other ? b('bid-csv', '导出建议', 'download', 'primary') : '')
      ) +
      (!p().rules ? msg('当前沿用初始规则，请先核对本校的平台划分和分数。') : '') +
      (draft.length || res.pending.length ? reviewStrip(res) : '') +
      (res.missing.length
        ? '<section class="card pad">' +
          msg('以下草案未指定有效平台，暂不参与分配。', 'caution') +
          res.missing
            .map((r) => line(r.name, [r.pool, sectionLabel(r)].filter(Boolean).join(' · '), editBid(r)))
            .join('') +
          go('school', '查看学校规则') +
          '</section>'
        : '') +
      (draft.length
        ? groups + other
        : noData(
            '还没有需要安排的课',
            '选择班次加入草案。已修、在修、代选均不参与分配。',
            'bid',
            go('plan', '去选课', 'primary')
          )) +
      (res.excluded.length
        ? msg(
            '不计入投分的课有 ' +
              res.excluded.map((r) => r.name + '（' + M.STATUS[r.status] + '）').join('、')
          )
        : '') +
      (hasPoints
        ? '<section class="card pad gap"><h2>怎样看这些分数</h2><p class="text">参考来自同课历史或手填值。优先保护必保教师、必修和最后计划学期。可延期选修按设置的目标加分和步长分配。要求用完时可能多投。不同学期的预算若变化，请先核对历史权重是否可比。</p><p class="text">同分也可能落选。所有建议只保存在本机，请在学校官网核对并自行提交。</p></section>'
        : '')
    );
  }
  function bidEvidence(r) {
    if (!r.evidence?.length) return '';
    const x = r.points, key = E.teacherKey(r.teacher);
    const same = key ? r.evidence.filter(v => E.teacherKey(v.teacher) === key) : [];
    const tally = rows => {
      const above = rows.filter(v => x > v.min).length, tie = rows.filter(v => x === v.min).length;
      return '超过 ' + above + ' 班，压线 ' + tie + ' 班，低于 ' + (rows.length - above - tie) + ' 班';
    };
    const peak = same.reduce((v, o) => Math.max(v, o.min), -1);
    const risk = Math.max(peak, r.guardLine ?? -1);
    const step = r.policy.step;
    const need = (Math.floor(risk / step) + 1) * step;
    let note = '';
    if (x <= risk) {
      note = (peak === risk ? '同师历史最高门槛 ' : '高位情景 ') + risk + ' 分，' +
        (need > r.policy.cap ? '单门上限内无法严格超过' : '按步长还需 ' + (need - x) + ' 分才能超过');
    } else if (!same.length) note = '缺少同师记录，其他老师的热度可能不同';
    return (note ? '<p class="warn-text">' + h(note) + '</p>' : '') +
      '<details><summary style="cursor:pointer">用建议分对照历史</summary><p>同课记录中，' +
      tally(r.evidence) + '。' + (same.length ? '其中同师记录里，' + tally(same) + '。' : '') +
      '压线仍有风险，班次数不代表本轮中选率。</p>' +
       b('replay-course', '看历史预测误差', '', 'link', id(r)) + '</details>';
  }
  function progress() {
    const s = M.progress(db),
      t = p().term;
    const stats = [
      ['已修学分', num(s.done)],
      ['毕业还差', s.remain === null ? '待设置' : num(s.remain)],
      ['在修及代选', num(s.now)],
      ['拟选学分', num(s.draft)],
      ['加权绩点', s.gpa == null ? '—' : s.gpa.toFixed(2)],
    ];
    const groups = s.groups
      .map(
        (g) =>
          '<div class="group-line"><div class="heading"><strong>' +
          h(g.id) +
          '</strong><span>' +
          num(g.done) +
          ' / ' +
          (g.need == null ? '未设目标' : g.need + ' 学分') +
          '</span></div>' +
          bar(g.done, g.need) +
          '<p>在修及代选 ' +
          g.now +
          ' · 拟选 ' +
          g.draft +
          (g.remain == null ? '' : ' · 还差 ' + g.remain + ' · 全部通过后还差 ' + g.after) +
          '</p></div>'
      )
      .join('');
    const todo = (c) =>
      line(
        c.name,
        [
          c.group,
          (c.credit ?? '待核') + ' 学分',
          c.terms.length ? c.terms.map(E.termLabel).join(' / ') : '学期待核',
          M.picked(c) ? E.termLabel(M.picked(c).term) + '已拟选' : M.STATUS[c.status],
        ].join(' · '),
        b('detail', '查看', '', 'small', id(c))
      );
    return (
      title(
        tabs.progress,
        '只统计已录入课程 · 按课程代码去重',
        b('profile', '设置学分目标', 'settings') + b('suggest', '按学分找课', 'add', 'primary')
      ) +
      '<section class="card pad"><div class="metrics">' +
      stats.map(([k, v]) => '<div><small>' + k + '</small><strong>' + v + '</strong></div>').join('') +
      '</div>' +
      '<p class="sub">总目标 ' +
      (s.goal ?? '未设置') +
      ' 学分。绩点按 ' +
      s.graded +
      ' 门有学分和绩点的已出成绩课程加权，含未通过记录。重修和学分认定请以教务审核为准。</p></section>' +
      (s.unknown ? msg('有 ' + s.unknown + ' 门课缺少学分，暂未计入。', 'caution') : '') +
      '<div class="two-col gap"><section class="card pad"><h2>各模块进度</h2>' +
      (groups || '<p class="sub">导入课程或添加学分模块后显示。</p>') +
      '</section>' +
      '<section class="card pad"><h2>尚未安排或通过的必修 · ' +
      s.missing.length +
      '</h2>' +
      (s.missing
        .slice(0, expanded ? 3000 : 6)
        .map(todo)
        .join('') || '<p class="sub">已录入的课程中没有待安排的必修。</p>') +
      (s.missing.length > 6 ? b('expand', expanded ? '收起' : '展开全部', '', 'link') : '') +
      '</section></div>' +
      '<section class="card pad gap"><h2>所有学期</h2><p class="sub">计划学期来自导入资料。实际开课和选课资格需核对本轮教务表。点击学期查看课程与成绩。</p>' +
      Array.from({ length: p().count }, (_, i) => {
        const k = i + 1,
          rows = M.schedule(db, k),
          all = db.courses.filter((c) => c.terms.includes(k) || M.options(c, k).length || M.active(c, k));
        return line(
          E.termLabel(k) + '  ·  ' + E.termNo(k, p().year),
          '计划或开课 ' +
            all.length +
            ' 门 · 已修 ' +
            E.sum(rows, (r) => (r.status === 'done' ? 1 : 0)) +
            ' 门 · 课表合计 ' +
            num(E.sum(rows, (r) => r.credit)) +
            ' 学分',
          b('semester', k === t ? '当前学期' : '查看详情', 'next', 'small', attr('term', k))
        );
      }).join('') +
      '</section>' +
      '<section class="card pad gap"><h2>成绩明细</h2>' +
      (db.courses
        .filter((c) => ['done', 'failed'].includes(c.status) || c.score)
        .sort((a, b) => a.taken - b.taken)
        .map((c) =>
          line(
            c.name,
            [
              c.taken ? E.termLabel(c.taken) : '学期待核',
              M.STATUS[c.status],
              (c.credit ?? '—') + ' 学分',
              '成绩 ' + (c.score || '—'),
              '绩点 ' + (c.gp ?? '—'),
            ].join(' · '),
            b('edit', '编辑', '', 'small', id(c))
          )
        )
        .join('') || '<p class="sub">导入自己的成绩表后可查看。</p>') +
      '</section>'
    );
  }

  function localPaths() {
    if (!locations || demo) return '';
    return '<section class="card pad gap" style="overflow-wrap:anywhere"><h2>存储位置</h2>' +
      '<p class="text">应用目录　' + h(locations.program) + '</p><p class="text">数据目录　' +
      h(locations.data) + '</p><p class="text">更改位置请先导出备份，退出后重新运行安装包，选择新的空目录。</p></section>';
  }
  function data() {
    return (
      title(
        tabs.data,
        demo ? '示例资料只在当前窗口中存在' : '本机资料由你管理，建议定期导出备份。',
        b('profile', '规划设置', 'settings')
      ) +
      '<div id="local-paths">' + localPaths() + '</div>' +
      '<section class="card pad"><h2>当前资料</h2>' +
      line(
        '课程和教学班',
        db.courses.length +
          ' 门课 · ' +
          E.sum(db.courses, (c) => c.sections.length) +
          ' 个班 · ' +
          db.history.length +
          ' 条历史权重',
        b('import', '导入', 'import', 'primary')
      ) +
      line(
        '上次导入或核对',
        date(db.imported) + ' · 不会在后台登录或自动刷新学校数据',
        b('portal', '打开教务', 'school')
      ) +
      (Object.keys(db.verified).length
        ? '<details><summary>各类表格最近核对时间</summary>' +
          Object.entries(db.verified)
            .map(([k, s]) => line(T.kinds[k], date(s)))
            .join('') +
          '<p class="sub">记录的是本机导入时间。分页或部分更新时只代表最后一次核对的表格，不代表全校数据版本。</p></details>'
        : '') +
      line('上次编辑', date(db.updated), b('backup', '导出备份', 'download')) +
      line(
        '恢复备份',
        '预览内容后再替换当前资料。请勿将个人备份发给他人。',
        b('restore', '选择备份', 'import')
      ) +
      (native
        ? line('教务登录', '教务窗口使用独立的临时浏览环境，关闭后结束本次会话。再次打开可能需要重新登录。')
        : msg('浏览器可能按文件路径隔离数据。改名、移动文件、清除浏览数据或换浏览器前，请先导出备份。')) +
      '</section>' +
      (db.layouts.length
        ? '<section class="card pad gap">' +
          line(
            '已记住的列对应',
            db.layouts.length + ' 份表格布局',
            b('forget-columns', '清空列对应', 'drop', 'small')
          ) +
          '</section>'
        : '') +
      '<section class="card pad gap"><h2>导入模板</h2><p class="sub">下载带表头的空白表格，填好后导入。也可以直接复制带表头的教务表格。</p><div class="row wrap">' +
      Object.keys(T.templates)
        .map((k) => b('template', T.kinds[k], 'download', 'small', attr('kind', k)))
        .join('') +
      '</div></section>' +
      '<section class="card pad gap">' +
      (demo
        ? line('结束体验', '示例中的修改会被清空。', b('exit-demo', '退出示例', 'exit'))
        : line(
            '清空本机资料',
            '仅清空这个版本中保存的规划、课程与历史，不影响教务系统。',
            b('clear', '清空资料', 'drop', 'warn-btn')
          )) +
      '</section>'
    );
  }
  function help() {
    const helpItem = (i, name, s, act, label, attrs = '') =>
      '<div class="guide-step"><span>' +
      i +
      '</span>' +
      line(name, s, b(act, label, 'next', 'small', attrs)) +
      '</div>';
    return (
      title(
        tabs.help,
        'Quill · 1.7.0 · 独立开发的个人规划工具',
        demo ? b('exit-demo', '退出示例', 'exit') : b('demo', '体验虚构示例', 'eye', 'tint')
      ) +
      '<div id="version-controls">' + updateControls() + '</div>' +
      '<section class="card pad">' +
      helpItem(
        1,
        '先设年级、学期和选课方式',
        '填入学年份和学制，再选择准备选课的学期。再到「学校与规则」选模板或导入规则表。毕业总学分和模块目标按学校的培养方案填写。',
        'profile',
        '去设置'
      ) +
      helpItem(
        2,
        '先导入培养方案，再补成绩和开课表',
        '在教务中查找「我的计划」「计划完成情况」「我的成绩」和「全校开课查询」。' +
          (native
            ? '核对域名并同意风险告知后，自行登录，点「读取本页」。退出或撤销后授权即结束。'
            : '复制带表头的表格，粘贴到导入窗口。') +
          '也能导入 Excel 或 CSV。每次只读当前表格，学校调整后请重新导入。',
        'import',
        '导入课程'
      ) +
      helpItem(
        3,
        '选择自己的班次',
        '选择课程名，再选老师和时间。没有正式开课表时，可添加待定班。加入草案前请核对实际开课、平台和资格。代选课把状态改为「已代选」。',
        'nav',
        '去选课',
        attr('tab', 'plan')
      ) +
      helpItem(
        4,
        '核对冲突和投分',
        '先看「检查与备选班」里的必修和冲突，再展开「用建议分对照历史」查看误差。缺少同课数据时分数仅作预留。',
        'nav',
        '看投分',
        attr('tab', 'bid')
      ) +
      helpItem(
        5,
        '补选时先看余量',
        '先导入已选课表，再用雷达预览可选班次。只读你提供的表格，余量变化后请重新读取，考试与资格另核。',
        'radar',
        '余量雷达'
      ) +
      helpItem(
        6,
        '到官网完成选课',
        '本地草案不会提交到学校。核对名额、投分平台和截止时间后，在教务网站确认。选课结果公布后重新导入已选课表。',
        'portal',
        '打开教务'
      ) +
      '</section>' +
      '<section class="card pad gap"><h2>常见问题</h2>' +
      [
        [
          '怎样连接自己的学校？',
          '在学校与规则中保存学校公布的 HTTPS 教务入口。保存网址不会访问网站。不同意授权时可直接手动导入。只支持当前可见的部分网页表格，复杂登录、图片、PDF、跨域组件和列表页可能无法识别。',
        ],
        [
          '怎样适配学校的列名和规则？',
          '导入时点「调整列对应」指定表头和字段。可选择只在本机记住列次序。学校有平台表时选「平台选课规则」，纯文字通知可用规则模板或自定义说明。补充说明只提醒，不执行。',
        ],
        [
          '时间怎么写？',
          '如「周二 3-4节 1-16周」或「周四 1-2节 1-15周(单)」。多段用分号隔开。考试写成「2030-06-02 09:00-11:00」。无法识别的部分会提示核对。',
        ],
        [
          '为什么还有余分？',
          '按学校与规则中的预算分组计算。若院校强制花完，可在平台设置中勾选「必须用完」。锁分、步长或上限不相容时会停止并说明原因。',
        ],
        [
          '预测从哪里来？',
          '同课程的历史门槛提供基准，同教师记录更优先。仅在容量低于同师历史中选人数中位数时上调压力。按历史分布比较高位缺口和最差两成情景，压线不算严格超过。情景值没有统计置信保证，无法预知本轮落选线。',
        ],
        [
          '为什么毕业进度和学校有差别？',
          '只统计你确认的课程和目标。不同代码的替代关系、跨项目抵扣、重修、免修、特殊毕业条件与课程门槛需按学校认定调整。同一个代码只保留一份有效成绩。',
        ],
        [
          '如何换电脑或给同学用？',
          '换电脑前导出个人备份，到新设备恢复。给同学只需发送原始安装包或单文件网页版，个人备份只留给自己。',
        ],
        [
          '关于 Quill',
          'Quill 在英文中是羽毛笔的意思。面向个人的非官方工具，无学校背书。程序在本机运算，资料未加密，请妥善保管设备和备份。项目原创代码采用 MIT 许可。网页内含 Papa Parse 和 Fuse.js，完整许可见下方。Windows 版本另含微软浏览组件，许可见安装目录。',
        ],
      ]
        .map(([k, v]) => '<details><summary>' + h(k) + '</summary><p class="text">' + h(v) + '</p></details>')
        .join('') +
      '<details><summary>开源许可</summary><pre id="license">__LICENSE__</pre></details></section>'
    );
  }
  const field = (label, name, v = '', placeholder = '', extra = '', cls = '') =>
    '<label class="field ' +
    cls +
    '"><span>' +
    h(label) +
    '</span><input name="' +
    name +
    '" value="' +
    h(v) +
    '" placeholder="' +
    h(placeholder) +
    '" ' +
    extra +
    '></label>';
  const dropdown = (label, name, opts, cls = '') =>
    '<label class="field ' +
    cls +
    '"><span>' +
    h(label) +
    '</span><select name="' +
    name +
    '">' +
    opts +
    '</select></label>';
  const check = (name, label, checked = false) =>
    '<label class="check"><input type="checkbox" name="' +
    name +
    '" ' +
    (checked ? 'checked' : '') +
    '>' +
    h(label) +
    '</label>';
  const find = (name) => modal.querySelector('[name="' + name + '"]');
  const v = (name) => find(name)?.value.trim() || '';
  const grid = (s) => '<div class="form-grid">' + s + '</div>';
  const numberInput = 'inputmode="decimal" autocomplete="off"';
  function groupRow(g = {}) {
    return (
      '<div class="row module">' +
      field('模块名称', 'group', g.name, '与表格的模块名一致', 'list="groups"') +
      field('最低学分', 'goal', g.goal, '学分', numberInput) +
      iconButton('del-group', '移除模块', 'close') +
      '</div>'
    );
  }
  function groupList() {
    return (
      '<datalist id="groups">' +
      [...new Set([...db.courses.map((c) => c.group), ...p().groups.map((g) => g.name)])]
        .map((s) => opt(s, s))
        .join('') +
      '</datalist>'
    );
  }
  function profile() {
    const a = p();
    dialog(
      '规划设置',
      grid(
        field('专业或计划名称（可选）', 'major', a.major, '自定义名称', 'maxlength="60"', 'span') +
          field('入学年份', 'year', a.year, '四位年份', numberInput) +
          dropdown(
            '学制',
            'count',
            Array.from({ length: 11 }, (_, i) => opt(i + 2, i + 2 + ' 学期', a.count)).join('')
          ) +
          dropdown('规划学期', 'term', termOpts(a), 'span') +
          field('毕业总学分', 'goalTotal', a.goal, '可选', numberInput) +
          field('学期目标学分', 'limit', a.limit, '可选', numberInput) +
          dropdown('建议策略', 'mode', options(M.MODES, a.mode))
      ) +
        '<div class="rule-info-strip"><small>' +
        h(R.summary(a)) +
        '</small><small>在「学校与规则」修改</small></div>' +
        '<div class="heading gap"><h3>模块最低学分</h3>' +
        b('add-group', '加模块', 'add', 'small') +
        '</div><p class="sub">按培养方案填写，不清楚的可暂时留空。已有课程按原学期序号保留。</p>' +
        groupList() +
        '<div id="modules">' +
        (a.groups.length ? a.groups : [{}]).map(groupRow).join('') +
        '</div>',
      cancel + b('save-profile', '保存设置', 'check', 'primary')
    );
  }
  function saveProfile() {
    const groups = $$('.module')
      .map((el) => ({
        name: el.querySelector('[name=group]').value.trim(),
        goal: el.querySelector('[name=goal]').value.trim(),
      }))
      .filter((g) => g.name || g.goal);
    const profile = M.profile({
      major: v('major'),
      year: v('year'),
      count: v('count'),
      term: v('term'),
      goal: v('goalTotal'),
      limit: v('limit'),
      split: p().split,
      school: p().school,
      rules: p().rules,
      mode: v('mode'),
      groups,
    });
    change((x) => (x.profile = profile), '设置已保存', { reset: true });
  }
  function edit(c) {
    editContext = { code: c?.code };
    const defaults = c || { name: '', code: '', terms: [p().term], type: '待核', status: 'open' };
    dialog(
      c ? '编辑课程' : '添加课程',
      grid(
        field('课程名称', 'name', defaults.name, '请输入课程名称', 'maxlength="120"', 'span') +
          field('课程代码', 'code', defaults.code, '留空自动生成', c ? 'readonly' : 'maxlength="50"') +
          field('学分', 'credit', c?.credit, '可暂时留空', numberInput) +
          dropdown('课程性质', 'type', M.TYPES.map((t) => opt(t, t, defaults.type)).join('')) +
          field('学分模块', 'group', c?.group, '按培养方案填写', 'list="groups"') +
          groupList()
      ) +
        '<h3 class="field-title">建议开课学期</h3><div class="checks">' +
        Array.from({ length: p().count }, (_, i) =>
          check('term' + (i + 1), E.termLabel(i + 1), defaults.terms.includes(i + 1))
        ).join('') +
        '</div>' +
        '<p class="sub">不确定时可全部取消。此处记录计划学期，实际开课以教务为准。</p>' +
        grid(
          dropdown('修读状态', 'status', options(M.STATUS, defaults.status)) +
            dropdown('修读学期', 'taken', opt('', '未指定', c?.taken ?? '') + termOpts(p(), c?.taken ?? '')) +
            field('成绩', 'score', c?.score, '分数或等级', 'maxlength="32"') +
            field('绩点', 'gp', c?.gp, '可选', numberInput)
        ) +
        msg('已修、在修和代选不参与投分。若改到其他修读学期，原草案班次会移出。'),
      (c ? b('delete', '删除课程', 'drop', 'warn-btn left', id(c)) : '') +
        cancel +
        b('save-course', c ? '保存' : '保存并选班', 'check', 'primary')
    );
  }
  function saveCourse() {
    const old = course(editContext.code),
      status = v('status'),
      taken = ['open', 'omit'].includes(status) ? null : v('taken');
    let code = v('code');
    if (!code) {
      let n = db.courses.length + 1;
      while (course('LOCAL-' + n)) n++;
      code = 'LOCAL-' + n;
    }
    code = M.codeKey(code);
    M.assert(old || !course(code), '这个代码已经存在，请在课程详情添加其他班次');
    const s = old && M.picked(old);
    const c = M.course(
      {
        ...old,
        name: v('name'),
        code,
        status,
        taken,
        credit: v('credit'),
        group: v('group'),
        type: v('type'),
        score: v('score'),
        gp: v('gp'),
        terms: Array.from({ length: p().count }, (_, i) => i + 1).filter((i) => find('term' + i).checked),
        pick:
          s &&
          ((['assigned', 'taking', 'done'].includes(status) && s.term === +taken) ||
            (['failed', 'open'].includes(status) && !M.closed(old)))
            ? old.pick
            : null,
      },
      p().count
    );
    change(
      (x) => {
        if (old) x.courses[x.courses.findIndex((y) => y.code === old.code)] = c;
        else x.courses.push(c);
      },
      '课程已保存',
      { tab: old ? null : 'plan' }
    );
    if (!old && !M.closed(c) && c.status !== 'omit') detail(course(c.code));
  }

  function detail(c) {
    const t = p().term,
      s = M.picked(c),
      price = M.priced(db),
      all = M.options(c, t),
      canPick = !M.closed(c) && c.status !== 'omit';
    let info =
      '<div class="row wrap compact">' +
      [c.type, c.group, M.STATUS[c.status], (c.credit ?? '—') + ' 学分'].map((v) => chip(v)).join('') +
      '</div>' +
      '<p class="text">建议开课学期　' +
      h(c.terms.map(E.termLabel).join('、') || '待核对') +
      '</p>';
    if (c.taken || c.score || c.gp !== null)
      info +=
        '<p class="text">修读学期　' +
        h(c.taken ? E.termLabel(c.taken) : '待核') +
        '　成绩 ' +
        h(c.score || '—') +
        '　绩点 ' +
        num(c.gp) +
        '</p>';
    if (s && s.term !== t) info += msg('已有' + E.termLabel(s.term) + '的班次，重新选择将替换它。');
    if (!canPick)
      info += msg('课程为「' + M.STATUS[c.status] + '」，不会参与本轮投分。可编辑状态或补充班次时间。');
    if (!c.terms.includes(t) && !all.length)
      info += msg('当前学期未查到开课记录，请先核对学校安排。', 'caution');
    info +=
      '<div class="heading gap"><h3>' +
      E.termLabel(t) +
      ' · ' +
      all.length +
      ' 个班次</h3>' +
      b('class-edit', '添加班次', 'add', 'small', id(c)) +
      '</div>';
    info += all
      .map((s) => {
        const selected = M.sk(s) === c.pick,
          attrs = id(c) + ' ' + attr('key', M.sk(s)),
          r = price(M.row(c, s, t)),
          f = r.forecast;
        const conflict = M.schedule(db)
          .filter((x) => x.code !== c.code && E.conflict(x, r).length)
          .map((x) => x.name);
        return (
          '<div class="option ' +
          (selected ? 'current' : '') +
          '"><div class="heading"><div class="row wrap compact"><strong>' +
          h(sectionLabel(s)) +
          '</strong>' +
          chip(r.policy ? R.label(r.policy.name) : '平台待核') +
          (s.pref === 'normal' ? '' : chip(M.PREF[s.pref], 'main-chip')) +
          '</div>' +
          iconButton('class-edit', '编辑班次', 'edit', attrs) +
          '</div><p>' +
          h([s.time || '时间待定', s.place, s.exam ? '考试 ' + s.exam : ''].filter(Boolean).join(' · ')) +
          '</p>' +
          (conflict.length ? msg('与 ' + conflict.join('、') + ' 时间冲突', 'caution') : '') +
          '<div class="heading"><small>' +
          h(
            [
              !r.policy
                ? '请先选择平台'
                : !R.isBid(r.policy)
                  ? R.METHODS[r.policy.method] + ' · 无需投分'
                  : f.unpriced
                    ? '历史数据不足'
                    : f.kind + ' · 预测 ' + f.central + ' 分',
              R.isBid(r.policy) && E.present(s.lock) ? '锁定 ' + s.lock + ' 分' : '',
              R.isBid(r.policy) && s.reservePool ? '独占预算' : '',
            ]
              .filter(Boolean)
              .join(' · ')
          ) +
          '</small>' +
          (canPick
            ? selected
              ? b('unpick', '移出草案', '', 'small', attrs)
              : b('pick', c.pick ? '改选此班' : '加入草案', 'add', 'primary small', attrs)
            : c.taken === t
              ? selected
                ? chip('已关联', 'good')
                : b('attach', '关联班次', '', 'small', attrs)
              : '') +
          '</div></div>'
        );
      })
      .join('');
    if (!all.length) info += '<p class="sub">可以录入教师和时间，暂时不清楚时也能先做待定草案。</p>';
    const rest = [...new Set(c.sections.map((s) => s.term).filter((x) => x !== t))];
    if (rest.length)
      info +=
        '<div class="row wrap gap"><span>其他班次</span>' +
        rest.map((k) => b('semester', E.termLabel(k), '', 'small', attr('term', k))).join('') +
        '</div>';
    dialog(
      c.name,
      info,
      b('edit', '编辑课程', 'edit', 'left', id(c)) +
        (canPick && !all.length ? b('placeholder', '先加待定班', 'add', 'tint', id(c)) : '') +
        b('close', '完成', '', 'primary'),
      true,
      c.code
    );
  }
  function classEdit(c, s) {
    editContext = { code: c.code, key: s ? M.sk(s) : null };
    const t = s?.term || p().term,
      canPick = !M.closed(c) && c.status !== 'omit';
    dialog(
      s ? '编辑班次' : '添加班次',
      grid(
        field('课程序号', 'section', s?.section, '多个班次时请区分') +
          field('任课教师', 'teacher', s?.teacher, '按教务表填写') +
          dropdown('选课平台', 'pool', portalUI.poolOptions(s?.pool)) +
          dropdown('教师偏好', 'pref', options(M.PREF, s?.pref)) +
          field(
            '上课时间',
            'time',
            s?.time?.replaceAll('\n', '；'),
            '周二 3-4节 1-16周；周五 1-2节 1-8周',
            'maxlength="500"',
            'span'
          ) +
          field('上课地点', 'place', s?.place, '教室或线上') +
          field('教学班容量', 'capacity', s?.capacity, '可选', numberInput) +
          field('考试时间', 'exam', s?.exam, '如 2030-06-02 09:00-11:00 或 考查', '', 'span') +
          '<div class="span" id="bid-options">' +
          grid(
            field('手录参考权重', 'min', s?.min, '未知请留空', numberInput) +
              field('锁定投分', 'lock', s?.lock, '可选', numberInput)
          ) +
          '<div class="checks">' +
          check('reserve', '独占这组投分预算', s?.reservePool) +
          '</div></div>' +
          '<div id="order-options" class="span">' +
          field('志愿顺序（1 最优先）', 'order', s?.order, '可留空，由系统给出建议', numberInput) +
          '</div>'
      ) + '<div id="class-policy"></div>',
      (s ? b('delete-class', '删除班次', 'drop', 'warn-btn left') : '') +
        b('detail', '返回', '', '', id(c)) +
        b('save-class', '保存', '', '', attr('choose', 0)) +
        (canPick && (!s || M.sk(s) !== c.pick)
          ? b('save-class', '保存并加入', 'check', 'primary', attr('choose', 1))
          : ''),
      true,
      c.name + ' · ' + E.termLabel(t)
    );
    refreshClassPolicy();
  }
  function refreshClassPolicy() {
    const pol = R.effective(p(), v('pool'));
    $('#bid-options').hidden = !R.isBid(pol);
    $('#order-options').hidden = pol?.method !== 'rank';
    $('#class-policy').innerHTML = msg(
      !pol
        ? '暂未指定平台，不会分配分数。'
        : R.isBid(pol)
          ? '预算 ' +
            pol.budget +
            ' 分，单课 ' +
            pol.floor +
            '–' +
            pol.cap +
            ' 分，步长 ' +
            pol.step +
            '。独占时这组预算中不允许其他草案。'
          : [R.METHODS[pol.method], R.STEPS[pol.method], pol.note].filter(Boolean).join(' · ')
    );
  }
  function saveClass(choose) {
    const { code, key } = editContext,
      c = course(code),
      old = c.sections.find((s) => M.sk(s) === key);
    const s = M.section(
      {
        term: old?.term || p().term,
        section: v('section'),
        teacher: v('teacher'),
        pool: v('pool'),
        pref: v('pref'),
        time: v('time'),
        place: v('place'),
        exam: v('exam'),
        capacity: v('capacity'),
        min: R.isBid(R.effective(p(), v('pool'))) ? v('min') : old?.min,
        lock: R.isBid(R.effective(p(), v('pool'))) ? v('lock') : null,
        order: R.effective(p(), v('pool'))?.method === 'rank' ? v('order') : null,
        reservePool: R.isBid(R.effective(p(), v('pool'))) && find('reserve').checked,
      },
      p().count
    );
    const lockMessage = R.checkLock(s.lock, R.effective(p(), s.pool));
    M.assert(!lockMessage, lockMessage);
    M.assert(
      !c.sections.some((x) => M.sk(x) === M.sk(s) && M.sk(x) !== key),
      '这个班次已存在，请更改课程序号'
    );
    const action = () =>
      change(
        (x) => {
          const target = x.courses.find((y) => y.code === code);
          if (old) {
            target.sections = target.sections.filter((v) => M.sk(v) !== key);
            if (target.pick === key) target.pick = M.sk(s);
          }
          M.addSection(target, s, choose);
          if (
            !target.pick &&
            M.closed(target) &&
            target.taken === s.term &&
            M.options(target, s.term).length === 1
          )
            target.pick = M.sk(s);
        },
        choose ? '已加入草案' : '班次已保存'
      );
    const changed = old && (old.section !== s.section || E.teacherKey(old.teacher) !== E.teacherKey(s.teacher) ||
      R.key(old.pool) !== R.key(s.pool));
    if (changed && (s.min != null || s.lock != null || s.reservePool || s.order != null || s.pref !== 'normal')) {
      confirmAction('核对班次设置', msg('教师、班号或平台已修改。请核对这些设置是否仍适用于新班次。', 'caution') +
        line(c.name, [sectionLabel(s), s.pool, '偏好 ' + M.PREF[s.pref],
          s.lock != null ? '锁定 ' + s.lock + ' 分' : '', s.min != null ? '手录参考 ' + s.min + ' 分' : '',
          s.reservePool ? '独占预算' : '', s.order != null ? '志愿 ' + s.order : ''].filter(Boolean).join(' · ')),
        action, '确认新班设置');
    } else if (choose && c.pick && c.pick !== key)
      confirmAction(
        '替换原有班次',
        msg('将替换 ' + c.name + ' 的原班次，其他课程保持原样。'),
        action,
        '确认替换'
      );
    else action();
  }
  function choose(c, s, attach = false) {
    const action = () =>
      change(
        (x) => {
          const value = x.courses.find((y) => y.code === c.code);
          if (!s) {
            s = M.section({ term: p().term }, p().count);
            M.addSection(value, s);
          }
          if (attach) value.pick = M.sk(s);
          else M.select(value, s);
        },
        attach ? '已关联班次' : '已加入本地草案'
      );
    if (c.pick)
      confirmAction(
        '替换已有班次',
        msg(c.name + ' 原来安排在' + E.termLabel(M.picked(c).term) + '，确认后使用当前班次。'),
        action,
        '确认替换'
      );
    else action();
  }
  function suggest() {
    const a = M.suggest(db),
      item = (c) =>
        line(
          c.name,
          [
            c.group,
            (c.credit ?? '待核') + ' 学分',
            M.options(c, p().term).length ? '已有班次' : '待核实开课',
          ].join(' · '),
          b('detail', '选班', '', 'small', id(c))
        );
    dialog(
      '按学分找课',
      '<p class="text">先列本学期未安排的必修，再按模块顺序补足缺口，优先接近所需学分的组合。已修、在修、代选和草案都会先扣除。</p>' +
        '<h3>本期必修 · ' +
        a.must.length +
        ' 门</h3>' +
        (a.must.map(item).join('') || '<p class="sub">没有已知待安排的本期必修。</p>') +
        '<h3 class="gap">可补学分的选修 · ' +
        a.extra.length +
        ' 门</h3>' +
        (a.extra.map(item).join('') ||
          '<p class="sub">没有合适的组合。请确认已设模块目标、课程学分和建议学期。</p>') +
        (a.room < 0 ? msg('排入必修后超出目标 ' + -a.room + ' 学分', 'caution') : '') +
        msg('只给候选，不自动加入。请逐门核对时间、先修要求、剩余名额和资格。'),
      b('profile', '设置模块目标', 'settings') + b('close', '完成', '', 'primary'),
      true
    );
  }
  function reviewEdits(list, summary) {
    edits = list.map(z => ({ ...z, from: course(z.id).pick }));
    const preview = M.applyEdits(db, edits);
    const planned = M.bids(preview, false).groups;
    const original = new Map(M.bids(db, false).groups.flatMap(g => (g.items || []).map(r => [r.code, r.points])));
    dialog(
      '核对调整方案',
      msg(summary) +
        list
          .map((x) =>
            line(
              course(x.id).name,
              x.r ? '改为 ' + sectionLabel(x.r) + ' · ' + (x.r.time || '时间待定') +
                (E.prepare(x.r).missingExam ? ' · 考试待核' : '') : '推迟，移出本期草案'
            )
          )
          .join('') +
        (planned.length ? '<h3>调整后重新分配</h3>' + planned.map(g =>
          line((g.pool === '合计' ? '共用预算' : R.label(g.pool)) + '　' + g.used + ' / ' + g.budget + ' 分',
            g.items.map(r => {
              const old = original.get(r.code);
              return r.name + ' ' + (old != null && old !== r.points ? old + ' → ' : '') + r.points +
                ' 分' + (r.forecast.unpriced ? '（预留）' : r.margin <= 0 ? '（未严格超过）' : '');
            }).join('、'))).join('') : '') +
        msg('只更新本机草案。核对班次后，需到教务系统自行选课。'),
      cancel + b('apply-edits', '应用到草案', 'check', 'primary')
    );
  }
  function avoid() {
    const result = M.avoid(db);
    if (result.error) throw Error(result.error);
    if (!result.edits.length) {
      toast('当前没有更合适的可用班次');
      return;
    }
    reviewEdits(
      result.edits.map((r) => ({ id: r.id, r })),
      '共比较 ' +
        result.nodes +
        ' 个搜索节点，保留已锁定、必保和已确认班次。' +
        (result.cut ? '已达到比较上限。' : '') +
        '只排除了已知时间冲突。'
    );
  }
  function fallback(pool) {
    const a = M.bids(db).groups.find((g) => g.pool === pool).fallback.answer;
    reviewEdits(
      a.edits,
      '目标预算可减少 ' + a.saved + ' 分。优先保留课程，再减少换班次数。请检查待定考试时间与选课条件。'
    );
  }

  function download(name, content, type = 'text/plain;charset=utf-8') {
    const link = document.createElement('a'),
      url = URL.createObjectURL(new Blob([content], { type }));
    link.href = url;
    link.download = (demo ? '虚构示例-' : '') + name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const csv = (name, rows) =>
    download('Quill-' + name + '.csv', '\uFEFF' + T.csv(rows), 'text/csv;charset=utf-8');
  function exportBid() {
    const r = M.bids(db);
    M.assert(
      !r.missing.length && !r.groups.some((g) => g.error) && !r.other.some((g) => g.problems.length),
      '请先处理未定平台和选课规则冲突'
    );
    const rows = r.groups.flatMap((g) =>
      g.items.map((a) => [
        a.code,
        a.name,
        a.section,
        a.teacher,
        a.pool,
        a.provisional ? '' : a.points,
        a.forecast.central,
        a.forecast.unpriced ? '仅作预留' : a.forecast.kind,
        a.windowPolicy.label,
        '按权重投分',
        '',
        a.policy.note,
        a.forecastMin,
        a.margin,
        a.provisional ? '待补全草案' : a.forecast.unpriced ? '无历史，仅预留' :
          a.margin <= 0 ? '未严格超过参考线' : '仍须核对资格和容量',
        a.provisional ? a.points : '',
      ])
    );
    for (const g of r.other) {
      for (const a of g.list) {
        const n = a.suggestedOrder;
        rows.push([
          a.code,
          a.name,
          a.section,
          a.teacher,
          a.pool,
          '',
          '',
          '无需投分',
          '',
          R.METHODS[a.policy.method],
          a.policy.method === 'rank' ? n : '',
          a.policy.note,
          '',
          '',
          '',
          '',
        ]);
      }
    }
    csv('选课建议-' + E.termLabel(p().term), [
      [
        '课程代码',
        '课程名称',
        '课程序号',
        '教师',
        '平台',
        '建议分数',
        '预测参考',
        '依据',
        '加分规则',
        '选课方式',
        '志愿顺序',
        '备注',
        '分配参考',
        '高出参考分数',
        '需核对事项',
        '暂留预算',
      ],
      ...rows,
    ]);
  }
  let importOrigin = '', columnDraft = null;
  let radarRead = '', radarReadAt = 0, followingRequest = '';
  function stopRadar() {
    if (followingRequest && native) native.postMessage('stop-watch:' + followingRequest);
    followingRequest = '';
  }
  function resetRadar() {
    stopRadar();
    radarRead = '';
    radarReadAt = 0;
    showSeatRadar.reset?.();
  }
  function radarControls(snapshot, rows) {
    const scope = JSON.stringify([demo, p().school.url, p().school.name, p().year, p().count,
      snapshot.term, importOrigin || 'manual']);
    const now = Date.now(), id = radarRead;
    const base = { scope, capturedAt: radarReadAt || now };
    if (!native || !id || demo || !importOrigin || !portalUI.active() || rows !== matrix ||
        !SeatRadar.canFollow(snapshot)) return base;
    const sheet = Number(find('sheet')?.value || 0), revision = importRevision;
    base.follow = items => {
      try {
        M.assert(!demo && !conflictTab && modal.open && portalUI.active() && id === radarRead &&
          rows === matrix && revision === importRevision, '这张表已变，请重新从教务读取');
        const choices = SeatRadar.followRows(snapshot,items);
        // 仅发送已授权批次、工作表序号、行号与上课时间是否已核对。
        native.postMessage('start-watch:' + JSON.stringify({id,sheet,choices}));
        followingRequest = id;
      } catch (err) { fail(err); }
    };
    return base;
  }
  let importRevision = 0, fileRevision = 0, loading = false;
  function radarMode() {
    if (!$('#radar-help')) return;
    const active = v('kind') === 'radar';
    $('#radar-help').hidden = !active;
    $('#dialog-title').textContent = active ? '补选余量雷达' : v('kind') === 'rules' ? '导入平台规则' : '导入课程资料';
    $('.modal-head p').textContent = active ? '只读预览，不会修改课表或提交选课。' : '只保留识别出的课程字段。确认前不会修改本机资料。';
    const button = $('#modal [data-act="preview"]');
    if (button && !loading) button.innerHTML = I('eye') + (active ? '查看余量' : '预览数据');
    const paste = $('#paste');
    paste.placeholder = active ? SeatRadar.template.join('\t') : '课程代码\t课程名称\t学分\t建议学期';
    $('#import-help').hidden = active;
  }
  function invalidatePreview() {
    stopRadar();
    importRevision++;
    preview = null;
    if ($('#preview')) $('#preview').innerHTML = '';
    if ($('#import-entry')?.hidden) {
      $('#import-entry').hidden = false;
      $('.modal-actions').innerHTML = cancel + b('preview', '预览数据', 'eye', 'primary');
    }
    radarMode();
  }
  function setImportBusy(flag) {
    loading = flag;
    for (const el of $$('#modal [data-act="preview"], #modal [data-act="map-columns"], #modal [data-act="commit-import"]')) {
      el.disabled = flag;
      if (el.dataset.act === 'preview') el.innerHTML = I('eye') + (flag ? '正在读取…' : v('kind') === 'radar' ? '查看余量' : '预览数据');
    }
  }
  async function loadSource(read) {
    const ticket = ++fileRevision;
    const holder = $('#file');
    const current = () => modal.open && holder === $('#file') && ticket === fileRevision;
    invalidateMapping();
    setImportBusy(true);
    try {
      await read(current);
    } catch (e) {
      if (current()) throw e;
    } finally {
      if (current()) setImportBusy(false);
    }
  }
  function invalidateMapping() {
    invalidatePreview();
    columnDraft = null;
    if ($('#mappings')) $('#mappings').innerHTML = '';
  }
  function tableRows() {
    const rows = matrix || T.delimited(find('paste').value);
    M.assert(rows.length >= 2, '请先选择文件或粘贴带表头的表格');
    return rows;
  }
  async function mappingFor(rows, at = -1) {
    const node = $('#mappings'), revision = importRevision,
      kind = v('kind'),
      found = T.detect(rows, at);
    const scope = importOrigin || 'manual|' + (p().school.url || p().school.name);
    const id = await A.fingerprint(found.raw, scope, kind);
    if (!modal.open || revision !== importRevision || !node || node !== $('#mappings') || kind !== v('kind')) return null;
    const saved = id ? db.layouts.find((l) => l.id === id && l.cols.length === found.raw.length) : null;
    if (saved) found.cols = saved.cols.map((col, i) => (found.blocked[i] ? '' : col));
    return { ...found, id, saved: !!saved, remember: false, custom: false };
  }
  async function openMapper(at = -1) {
    if (loading) return;
    invalidatePreview();
    const rows = tableRows(),
      map = columnDraft && at < 0 ? columnDraft : await mappingFor(rows, at);
    if (!map) return;
    columnDraft = map;
    const choice = opt('', '跳过这列', '') + options(A.titles, '');
    const panel = $('#mappings');
    const relevant = map.labels.slice(0, 320).map((name, i) => {
      if (map.blocked[i])
        return (
          '<div class="mapping-row"><small>第 ' +
          (i + 1) +
          ' 列 · 身份或联系信息</small>' +
          chip('已排除') +
          '</div>'
        );
      return (
        '<div class="mapping-row"><span>' +
        h(name || '第 ' + (i + 1) + ' 列') +
        (map.fuzzy.includes(i) && !map.saved ? chip('请核对', 'main-chip') : '') +
        '</span>' +
        '<select class="map-col" aria-label="第 ' +
        (i + 1) +
        ' 列对应字段" data-index="' +
        i +
        '">' +
        choice +
        '</select></div>'
      );
    });
    panel.innerHTML =
      '<div class="mapping-panel"><div class="heading"><h3>调整列对应</h3>' +
      dropdown(
        '表头所在行',
        'header-row',
        rows
          .slice(0, Math.min(rows.length - 1, 32))
          .map((r, i) => opt(i, '第 ' + (i + 1) + ' 行', map.at))
          .join('')
      ) +
      '</div><p class="sub">左边是表格原列，右边是 Quill 字段。只指定需要的列，未匹配的列默认跳过。</p>' +
      relevant.join('') +
      (map.id
        ? '<div class="checks">' +
          check('remember-cols', '记住这组列对应，仅保存列次序和表头指纹', map.remember) +
          '</div>'
        : '') +
      '</div>';
    for (const el of panel.querySelectorAll('.map-col')) el.value = map.cols[+el.dataset.index] || '';
    panel.scrollIntoView({ block: 'start' });
  }
  async function prepareImport() {
    if (loading) return;
    const revision = ++importRevision;
    const rows = tableRows(),
      draft = columnDraft || (await mappingFor(rows));
    if (!draft || revision !== importRevision || loading || !modal.open) return;
    const fields = $$('.map-col');
    if (fields.length) {
      for (const el of fields) draft.cols[+el.dataset.index] = el.value;
      draft.custom = true;
      draft.remember = !!find('remember-cols')?.checked;
    }
    columnDraft = draft;
    if (
      !draft.cols.includes('code') &&
      !draft.cols.includes('section') &&
      !(draft.cols.includes('method') && draft.cols.includes('pool'))
    ) {
      await openMapper();
      throw Error('没能确定表头，请指定课程代码和名称，或平台名称与选课方式。');
    }
    const conflict = A.conflictMessage(draft.cols, rows[draft.at]);
    if (conflict) {
      if (!fields.length) await openMapper();
      throw Error(conflict);
    }
    if (v('kind') === 'radar') {
      const snapshot = SeatRadar.scan(rows, draft, db, +v('defaultTerm'));
      preview = null;
      $('#import-entry').hidden = true;
      $('.modal-actions').innerHTML = b('back-preview', '更换表格', 'undo') +
        (native && portalUI.active() ? b('return-radar', '返回教务', 'school', 'tint') : '') +
        b('close', '完成', 'check', 'primary');
      showSeatRadar($('#preview'), snapshot, { h, b, field, grid, check, toast, msg, term: E.termLabel(snapshot.term),
        ...radarControls(snapshot, rows) });
      $('.modal-body').scrollTop = 0;
      return;
    }
    const result = T.parse(rows, db, v('kind'), +v('defaultTerm'), draft);
    if (draft.custom && draft.id) {
      const old = db.layouts.filter((x) => x.id !== draft.id);
      if (draft.remember) old.push({ id: draft.id, cols: draft.cols.slice() });
      result.next.layouts = old.slice(-32);
    }
    if (draft.saved && !draft.custom) result.notes.push('已按你保存的列对应解析本表。');
    if (!draft.saved && !draft.custom && draft.fuzzy.length)
      result.notes.push(
        '请核对近似匹配：' +
          draft.fuzzy.map((i) => draft.labels[i] + ' → ' + A.titles[draft.cols[i]]).join('、')
      );
    previewData(result);
  }
  function importer(kind = 'auto', tables = null, origin = '', readId = '') {
    stopRadar();
    radarRead = origin && tables ? readId : '';
    radarReadAt = origin && tables ? Date.now() : 0;
    fileRevision++;
    importRevision++;
    loading = false;
    importOrigin = origin;
    columnDraft = null;
    importBook = null;
    matrix = null;
    preview = null;
    if (tables && tables.length) {
      importBook = {
        sheets: tables.map((rows, i) => ({ name: '表格 ' + (i + 1) + ' · ' + (rows.length - 1) + ' 行' })),
        rows: async (i) => tables[i],
      };
      matrix = tables[0];
    }
    dialog(
      kind === 'rules' ? '导入平台规则' : '导入课程资料',
      '<div id="import-entry">' +
        grid(
          dropdown('表格内容', 'kind', options({ ...T.kinds, radar: '余量雷达（只读）' }, kind)) +
            dropdown('缺少实际学期时使用', 'defaultTerm', termOpts(p(), p().term, true))
        ) +
        '<div id="radar-help" hidden>' + msg('选好对照学期，再读取可选班次或粘贴带班号、余量和上课时间的表格。先在「已选课表」录入正式课，才能核对时间。雷达只看当前表，不写入课程。') + '</div>' +
        '<div id="source-info" class="heading"><strong>' +
        p().year +
        ' 级 · ' +
        p().count +
        ' 学期</strong>' +
        b('profile', '修改年级或学制', 'settings', 'link') +
        '</div>' +
        '<div class="row wrap"><label class="btn file-btn">' +
        I('import') +
        '选择文件<input aria-label="选择表格文件" id="file" type="file" accept=".xlsx,.csv,.tsv,.txt"></label>' +
        (native ? b('portal', '从教务读取', 'school', 'tint') : '') +
        b('template', '下载空白模板', 'download', 'link') +
        '</div>' +
        '<div id="sheets"></div><label class="field"><span>或粘贴带表头的课程表格</span><textarea name="paste" id="paste" spellcheck="false" rows="6" placeholder="课程代码&#9;课程名称&#9;学分&#9;建议学期"></textarea></label>' +
        '<div class="heading"><small>' +
        h(importOrigin ? '表格来源 · ' + importOrigin : '列名不一样？可自行指定课程字段。') +
        '</small>' +
        b('map-columns', '调整列对应', 'settings', 'link') +
        '</div><div id="mappings"></div>' +
        (kind === 'rules'
          ? msg('表头至少包含平台名称和选课方式。投分平台还要有投分总数。先预览，确认后才替换规则。')
          : '') +
        '<p class="sub" id="import-help">支持 .xlsx、CSV 和制表符文本。先导入培养方案，再补成绩、班次和历史权重。学期可写「大二下」「4」或「1,3,5」。</p></div><div id="preview"></div>',
      cancel + b('preview', '预览数据', 'eye', 'primary'),
      true,
      '只保留识别出的课程字段。确认前不会修改本机资料。'
    );
    radarMode();
    if (importBook) {
      showSheets();
      if (importOrigin && tables.length === 1) prepareImport().catch(fail);
    }
  }
  function showSheets() {
    $('#sheets').innerHTML =
      '<div class="sheet-switch">' +
      dropdown('来源表格', 'sheet', importBook.sheets.map((s, i) => opt(i, s.name, 0)).join('')) +
      '<small id="sheet-info">已读 ' +
      matrix.length +
      ' 行，含表头</small></div>';
    find('paste').value = '';
  }
  async function loadFile(file) {
    if (!file) return;
    await loadSource(async current => {
      matrix = importBook = null;
      importOrigin = '';radarRead = '';radarReadAt = 0;
      $('#sheets').innerHTML = '';
      find('paste').value = '';
      M.assert(file.size <= Workbook.max, '文件过大，请拆分为 12 MB 以内的表格');
      const buffer = await file.arrayBuffer();
      if (!current()) return;
      const name = file.name.toLowerCase();
      if (name.endsWith('.xlsx')) {
        const book = await Workbook.open(buffer);
        if (!current()) return;
        const rows = await book.rows(0);
        if (!current()) return;
        importBook = book;
        matrix = rows;
        showSheets();
      } else {
        M.assert(/\.(csv|txt|tsv)$/.test(name), '请使用 .xlsx 工作簿或 CSV 文本');
        find('paste').value = Workbook.text(buffer);
      }
    });
  }
  function previewData(result) {
    preview = { ...result, revision: importRevision };
    const { changes, notes, errors, kind, identical } = result;
    const report =
      '<div class="heading"><h3>' +
      T.kinds[kind] +
      ' · ' +
      changes.length +
      ' 行有变动</h3>' +
      chip('相同 ' + identical + ' 行') +
      '</div>' +
      notes.map((n) => msg(n)).join('') +
      (errors.length
        ? msg(errors.length + ' 行需要修正。本次尚未导入。', 'caution') +
          errors
            .slice(0, 10)
            .map((s) => '<p class="warn-text">' + h(s) + '</p>')
            .join('')
        : '') +
      (changes.length
        ? '<div class="preview-list">' +
          changes
            .slice(0, 150)
            .map((z) =>
              line(
                z.name + '  ·  ' + z.code,
                z.detail,
                chip(z.update ? '更新' : '新增', z.update ? '' : 'good')
              )
            )
            .join('') +
          '</div>'
        : '<p class="sub">没有需要写入的新资料。</p>') +
      (changes.length > 150 ? msg('预览列出前 150 行，确认时写入所有有效变动。') : '') +
      (errors.length ? msg('如需只导入有效行，请先从原表移除错误行，再预览。') : '');
    $('#import-entry').hidden = true;
    $('#preview').innerHTML = report;
    $('.modal-body').scrollTop = 0;
    $('.modal-actions').innerHTML =
      b('back-preview', '返回修改', 'undo') +
      (errors.length || (!changes.length && !identical)
        ? b('close', '关闭')
        : b(
            'commit-import',
            kind === 'rules'
              ? '确认应用规则'
              : changes.length
                ? '确认导入 ' + changes.length + ' 行'
                : '确认已核对',
            'check',
            'primary'
          ));
  }
  function restore() {
    dialog(
      '恢复本机备份',
      '<p class="text">选择此前导出的个人 JSON 备份。可恢复兼容的旧版备份，确认前会展示课程数量和学业设置。</p><label class="btn file-btn">' +
        I('import') +
        '选择备份文件<input type="file" id="restore-file" accept=".json"></label>',
      cancel
    );
  }
  async function restoreFile(file) {
    if (!file) return;
    const ticket = ++fileRevision;
    M.assert(file.size <= Workbook.max, '备份文件过大');
    const holder = $('#restore-file');
    let value;
    try {
      value = M.check(JSON.parse(await file.text()));
    } catch (e) {
      if (ticket !== fileRevision || !modal.open || holder !== $('#restore-file')) return;
      throw Error('无法恢复，请检查是否为完整的 Quill 备份。' + (e instanceof SyntaxError ? '' : e.message));
    }
    if (ticket !== fileRevision || !modal.open || holder !== $('#restore-file')) return;
    confirmAction(
      '确认恢复备份',
      line(
        value.profile.major || '个人规划',
        value.profile.year +
          ' 级 · ' +
          value.courses.length +
          ' 门课 · ' +
          value.history.length +
          ' 条历史记录'
      ) +
        msg('恢复后会替换' + (demo ? '临时示例' : '当前本机资料') + '。请先备份需要保留的内容。', 'caution'),
      () => apply(value, '备份已恢复', { replace: true, tab: 'plan', reset: true }),
      '确认恢复',
      true
    );
  }
  const portalUI = SchoolUI({
    p,
    db: () => db,
    activeDemo: () => demo,
    dropWatch: resetRadar,
    dialog,
    b,
    h,
    attr,
    I,
    msg,
    chip,
    field,
    dropdown,
    check,
    find,
    v,
    grid,
    options,
    opt,
    title,
    cancel,
    change,
    toast,
    importer,
    native,
    render,
    fail,
  });
  function demoMode(on) {
    resetRadar();
    portalUI.revoke(true);
    demo = on;
    db = on ? example() : real;
    last = null;
    resetView();
    tab = 'plan';
    if (modal.open) modal.close();
    render();
  }
  function setTerm(t, newTab = false) {
    if (t !== p().term)
      change((data) => (data.profile.term = t), '已切换到' + E.termLabel(t), {
        reset: true,
        tab: newTab ? 'plan' : null,
        navigation: true,
      });
    else if (newTab) {
      if (modal.open) modal.close();
      navigate('plan');
    }
  }
  // 关注列表的局部事件会重画按钮。在捕获阶段撤销旧顺序对应的跟随。
  document.addEventListener('click', (evt) => {
    const action = evt.target.closest('.radar button[data-act]')?.dataset.act;
    if (action && /^radar-watch(?:-|$)/.test(action)) stopRadar();
  }, true);
  document.addEventListener('click', async (evt) => {
    const el = evt.target.closest('button[data-act]');
    if (!el || el.disabled) return;
    const d = el.dataset,
      c = d.code ? course(d.code) : null,
      s = d.key ? c?.sections.find((x) => M.sk(x) === d.key) : null;
    if ($('#error')) $('#error').hidden = true;
    try {
      if (portalUI.action(d.act, d, el)) return;
      switch (d.act) {
        case 'quill-close-mode':
          if (updateReady) native.postMessage('quill-close-mode');
          return;
        case 'quill-toggle':
          if (!updateReady) return;
          updateAuto = !updateAuto; saveUpdate(); paintUpdate(); checkWhenDue(); return;
        case 'quill-check':
        case 'quill-download':
          if (!updateReady) return;
          updateHidden = false; paintUpdate(); native.postMessage(d.act); return;
        case 'quill-hide':
          updateHidden = true; paintUpdate(); return;
        case 'nav':
          navigate(d.tab);
          break;
        case 'profile':
          profile();
          break;
        case 'close':
          modal.close();
          break;
        case 'confirm':
          pending?.();
          break;
        case 'save-profile':
          saveProfile();
          break;
        case 'add-group':
          $('#modules').insertAdjacentHTML('beforeend', groupRow());
          $('.module:last-child input').focus();
          break;
        case 'del-group':
          el.closest('.module').remove();
          break;
        case 'prev':
        case 'next':
          page += d.act === 'next' ? 1 : -1;
          $('#course-list').innerHTML = listContent();
          $('.filters').scrollIntoView({ block: 'center' });
          break;
        case 'all':
          filter = 'all';
          q = '';
          page = 1;
          render();
          break;
        case 'new':
          edit();
          break;
        case 'edit':
          edit(c);
          break;
        case 'save-course':
          saveCourse();
          break;
        case 'delete':
          confirmAction(
            '删除这门课？',
            msg(c.name + ' 的班次、成绩和草案将移出本机资料。历史权重保留。', 'caution'),
            () => change((x) => (x.courses = x.courses.filter((y) => y.code !== c.code)), '课程已删除'),
            '确认删除',
            true
          );
          break;
        case 'detail':
          detail(c);
          break;
        case 'class-edit':
          classEdit(c, s);
          break;
        case 'save-class':
          saveClass(d.choose === '1');
          break;
        case 'delete-class': {
          const { code, key } = editContext;
          confirmAction(
            '删除这个班次？',
            msg('如已加入草案，对应草案也会移出。', 'caution'),
            () =>
              change((x) => {
                const c = x.courses.find((y) => y.code === code);
                c.sections = c.sections.filter((s) => M.sk(s) !== key);
                if (c.pick === key) c.pick = null;
              }, '已删除班次'),
            '删除',
            true
          );
          break;
        }
        case 'placeholder':
          choose(c, null);
          break;
        case 'attach':
          choose(c, s, true);
          break;
        case 'pick':
          choose(c, s);
          break;
        case 'unpick':
          change((x) => (x.courses.find((y) => y.code === c.code).pick = null), '已移出本机草案');
          break;
        case 'expand':
          expanded = !expanded;
          render();
          break;
        case 'semester':
          setTerm(+d.term, true);
          break;
        case 'suggest':
          suggest();
          break;
        case 'review-plan':
          checkPlan();
          break;
        case 'replay-course':
          replayCourse(c);
          break;
        case 'preview-backup':
          previewBackup(c, d.key);
          break;
        case 'avoid':
          avoid();
          break;
        case 'fallback':
          fallback(d.pool);
          break;
        case 'apply-edits':
          apply(M.applyEdits(db, edits), '已更新草案');
          break;
        case 'demo':
          demoMode(true);
          break;
        case 'exit-demo':
          demoMode(false);
          break;
        case 'undo':
          if (last) apply(last, '已撤销上次编辑', { navigation: true, reset: true });
          break;
        case 'import':
          importer();
          break;
        case 'radar':
          importer('radar');
          break;
        case 'return-radar':
          portalUI.portal('radar');
          break;
        case 'import-history':
          importer('history');
          break;
        case 'map-columns':
          await openMapper();
          break;
        case 'forget-columns':
          confirmAction(
            '清空已记住的列对应？',
            msg('保留学校、课程和选课规则。'),
            () => change((x) => (x.layouts = []), '已清空列对应'),
            '确认清空'
          );
          break;
        case 'preview':
          await prepareImport();
          break;
        case 'back-preview':
          invalidatePreview();
          break;
        case 'commit-import': {
          M.assert(
            preview && preview.revision === importRevision && !loading && $('#import-entry')?.hidden &&
              !preview.errors.length && (preview.changes.length || preview.identical),
            '请先预览有效数据'
          );
          const count = preview.changes.length;
          preview.next.imported = new Date().toISOString();
          preview.next.verified[preview.kind] = preview.next.imported;
          apply(preview.next, count ? '已导入 ' + count + ' 行资料' : '已记录本次核对时间', {
            tab:
              preview.kind === 'rules'
                ? 'school'
                : preview.kind === 'history'
                  ? 'bid'
                  : preview.kind === 'grades'
                    ? 'progress'
                    : 'plan',
            reset: true,
          });
          break;
        }
        case 'template': {
          if (v('kind') === 'radar' && !d.kind) {
            csv('余量雷达模板', [SeatRadar.template]);
            break;
          }
          const k = d.kind || v('kind'),
            name = Object.hasOwn(T.templates, k) ? k : k === 'current' ? 'classes' : 'plan';
          csv(T.kinds[name] + '模板', [T.templates[name]]);
          break;
        }
        case 'calendar-csv':
          csv('课表-' + E.termLabel(p().term), [
            [
              '课程代码',
              '课程名称',
              '学分',
              '学期',
              '课程序号',
              '教师',
              '上课时间',
              '上课地点',
              '考试时间',
              '安排',
            ],
            ...M.schedule(db).map((r) => [
              r.code,
              r.name,
              r.credit,
              r.t,
              r.section,
              r.teacher,
              r.time,
              r.place,
              r.exam,
              r.confirmed ? M.STATUS[r.status] : '拟选',
            ]),
          ]);
          break;
        case 'bid-csv':
          exportBid();
          break;
        case 'backup':
          download(
            'Quill-个人备份-' + new Date().toISOString().slice(0, 10) + '.json',
            JSON.stringify(db, null, 2),
            'application/json'
          );
          break;
        case 'raw':
          download('Quill-未解析的原资料.json', raw, 'application/json');
          break;
        case 'restore':
          restore();
          break;
        case 'clear':
          confirmAction(
            '清空当前设备上的资料？',
            msg(
              '会移除本版本保存的课程、成绩、规划设置和历史权重。请先导出备份。此操作无法撤销。',
              'caution'
            ),
            () =>
              apply(M.empty(), '本机资料已清空', { clear: true, replace: true, tab: 'plan', reset: true }),
            '清空本机资料',
            true
          );
          break;

        case 'reload':
          location.reload();
          break;
      }
    } catch (e) {
      fail(e);
    }
  });
  document.addEventListener('input', (evt) => {
    const el = evt.target;
    if (el.closest('dialog') && $('#error')) $('#error').hidden = true;
    if (el.closest('#radar-results, .radar')) stopRadar();
    if (el.id === 'query') {
      q = el.value;
      page = 1;
      $('#course-list').innerHTML = listContent();
    }
    if (el.id === 'paste') {
      fileRevision++;
      invalidateMapping();
      setImportBusy(false);
      importOrigin = '';radarRead = '';radarReadAt = 0;
      matrix = importBook = null;
      $('#sheets').innerHTML = '';
      $('#file').value = '';
    }
  });
  document.addEventListener('change', async (evt) => {
    const el = evt.target;
    try {
      portalUI.onChange(el);
      if (el.name === 'accept-site') modal.querySelector('[data-act="open-external"]').disabled = !el.checked;
      if (el.name === 'pool') refreshClassPolicy();
      if (el.id === 'term') {
        setTerm(+el.value);
        return;
      }
      if (el.id === 'filter') {
        filter = el.value;
        page = 1;
        $('#course-list').innerHTML = listContent();
      }
      if (el.id === 'week') {
        week = +el.value;
        render();
      }
      if (el.name === 'count')
        find('term').innerHTML = termOpts({ count: +el.value }, Math.min(+el.value, +v('term')));
      if (el.name === 'status' && ['done', 'taking', 'assigned', 'failed'].includes(el.value) && !v('taken'))
        find('taken').value = p().term;
      if (el.id === 'file') await loadFile(el.files[0]);
      if (el.name === 'header-row') await openMapper(+el.value);
      if (el.name === 'kind') invalidateMapping();
      if (el.name === 'defaultTerm' || el.name === 'remember-cols' || el.classList.contains('map-col'))
        invalidatePreview();
      if (el.id === 'restore-file') await restoreFile(el.files[0]);
      if (el.name === 'sheet') {
        const i = +el.value, book = importBook;
        matrix = null;
        $('#sheet-info').textContent = '正在读取…';
        await loadSource(async current => {
          const rows = await book.rows(i);
          if (!current() || book !== importBook || el !== find('sheet') || +el.value !== i) return;
          matrix = rows;
          $('#sheet-info').textContent = '已读 ' + matrix.length + ' 行，含表头';
        });
      }
    } catch (e) {
      fail(e);
    }
  });
  window.addEventListener('storage', (evt) => {
    if (evt.key === KEY || evt.key === null) {
      resetRadar();
      portalUI.revoke(true);
      conflictTab = true;
      if (!demo) render();
    }
  });
  modal.addEventListener('close', () => {
    if (modal.open) return;
    stopRadar();
    radarRead = '';radarReadAt = 0;
    fileRevision++;
    importRevision++;
    loading = false;
    preview = null;
    pending = null;
    edits = null;
    importBook = matrix = null;
    columnDraft = null;
    importOrigin = '';
    editContext = null;
    modal.innerHTML = '';
  });
  render();
})();
