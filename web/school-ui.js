/* 学校页面采用与规划器相同的对话框。访问授权只保留在原生临时窗口。 */
const SchoolUI = (api) => {
  'use strict';
  const {
    p,
    db,
    activeDemo,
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
  } = api;
  const R = Rules;
  const $ = (q) => document.querySelector(q);
  let session = '',
    form = null,
    from = null,
    lastEntry = null,
    expected = '',
    returnKind = 'auto';
  const methodLabel = (x) => R.METHODS[x.method];
  const presetLabels = {
    abc: '成电三平台',
    shared: '统一投分',
    points: '分平台投分',
    first: '先到先得',
    lottery: '抽签',
    rank: '志愿排序',
    manual: '自定义',
  };
  const groups = () => R.get(p());
  const notes = (x) =>
    [x.limit ? '最多 ' + x.limit + ' 门' : '', x.credits ? '上限 ' + x.credits + ' 学分' : '', x.note].filter(
      Boolean
    );
  const groupMeta = (x) =>
    R.isBid(x)
      ? [
          (groups().shared ? '共用 ' : '独立 ') + x.budget + ' 分',
          '每门 ' + x.floor + '–' + x.cap + ' 分',
          '步长 ' + x.step,
          x.full ? '必须用完' : '可留余分',
          ...notes(x),
        ]
      : [R.STEPS[x.method], ...notes(x)];
  function knownOutside() {
    const existing = groups(),
      names = new Map();
    for (const c of db().courses)
      for (const s of c.sections)
        if (s.pool && !existing.platforms.some((a) => R.key(a.name) === R.key(s.pool)))
          names.set(R.key(s.pool), s.pool);
    return [...names.values()].slice(0, R.MAX_PLATFORMS);
  }
  function page() {
    const s = p().school,
      r = groups(),
      known = knownOutside();
    const card = (x) =>
      '<div class="policy-row"><div class="policy-index">' +
      I(R.isBid(x) ? 'bid' : x.method === 'rank' ? 'pin' : x.method === 'first' ? 'clock' : 'book', 20) +
      '</div><div class="grow"><div class="row wrap compact"><strong>' +
      h(R.label(x.name)) +
      '</strong>' +
      chip(methodLabel(x), R.isBid(x) ? 'main-chip' : 'good') +
      '</div><p class="sub">' +
      h(groupMeta(x).join(' · ')) +
      '</p></div>' +
      b('rules-editor', '编辑', 'edit', 'small', attr('focus', x.name)) +
      '</div>';
    return (
      title(
        '学校与规则',
        '先选一种常见规则，再按学校通知调整细节。',
        b('profile', '年级与学分', 'progress') + b('rules-editor', '编辑规则', 'settings', 'primary')
      ) +
      '<section class="card pad school-card"><div class="school-icon">' +
      I('school', 29) +
      '</div><div class="grow"><h2>' +
      h(s.name || '我的学校') +
      '</h2><p class="sub">' +
      h(s.url ? new URL(s.url).origin : '可填写教务入口，也可只用本地表格。') +
      '</p></div><div class="row wrap">' +
      b('school-link', s.url ? '修改入口' : '设置学校', 'edit') +
      b('portal', session ? '返回教务' : '打开教务', 'school', 'primary') +
      '</div></section>' +
      '<div class="school-layout gap"><section class="card pad"><div class="heading"><h2>当前选课规则</h2>' +
      chip(p().rules ? '已设置' : '初始示例', 'main-chip') +
      '</div><p class="sub">' +
      h(R.summary(p())) +
      '</p>' +
      (!p().rules ? msg('默认沿用旧版预算。学校规则可能不同，请先核对。') : '') +
      r.platforms.map((x) => card(R.effective(p(), x.name))).join('') +
      (known.length
        ? msg('表格里还有平台名 ' + known.slice(0, 6).join('、') + '。可以先核对，再添加需要的平台。') +
          b('rules-names', '按表格中的平台名设置', 'add', 'tint')
        : '') +
      '</section><div class="rail"><section class="card pad"><h2>从模板开始</h2><p class="sub">点一下带入设置，保存后才生效。</p><div class="templates">' +
      Object.entries(presetLabels)
        .map(([k, label]) => b('rules-preset', label, '', 'small', attr('preset', k)))
        .join('') +
      '</div></section>' +
      '<section class="card pad"><h2>学校有规则表？</h2><p class="sub">可以导入各平台的选课方式、分数和限报条件。纯文字通知请按原文设置。</p>' +
      b('rules-import', '导入规则表', 'import', 'full tint') +
      b('template', '下载空白模板', 'download', 'full ghost', attr('kind', 'rules')) +
      '</section>' +
      '<section class="card pad"><div class="row compact">' +
      I('lock', 16) +
      '<strong>每次授权都由你决定</strong></div><p class="sub">' +
      (native
        ? '保存入口不会连接学校。只有你同意并点「读取本页」后才读取表格。'
        : '浏览器单页支持手动导入。用 Windows 桌面版可授权读取当前网页。') +
      '</p></section></div></div>'
    );
  }
  function numField(text, k, value, ph = '') {
    return field(text, k, value, ph, 'inputmode="numeric" autocomplete="off"');
  }
  function row(x, i) {
    const bid = R.isBid(x),
      panel = 'rule-' + i;
    return (
      '<section class="platform-edit" id="' +
      panel +
      '"><div class="platform-core"><span class="rule-n">' +
      (i + 1) +
      '</span>' +
      field('平台名称', 'rule-name-' + i, x.name, '如专业选课', 'maxlength="40"') +
      dropdown('选课方式', 'rule-method-' + i, options(R.METHODS, x.method)) +
      (bid && !form.shared
        ? numField('可用总分', 'rule-budget-' + i, x.budget)
        : '<div class="compact-tag">' +
          chip(bid ? '共用预算' : '无需投分', bid ? 'main-chip' : 'good') +
          '</div>') +
      '</div>' +
      (!bid ? '<p class="sub">' + h(R.STEPS[x.method]) + '</p>' : '') +
      '<details class="rule-details" ' +
      (x.expanded ? 'open' : '') +
      '><summary>' +
      (bid ? '单课分数、步长与限报条件' : '限报条件与补充说明') +
      '</summary>' +
      '<div class="rule-fields">' +
      (bid
        ? numField('单课最低分', 'rule-min-' + i, x.min) +
          numField('单课最高分', 'rule-max-' + i, x.max, '默认可用总分') +
          numField('投分步长', 'rule-step-' + i, x.step) +
          numField('目标加分', 'rule-margin-' + i, x.margin)
        : '') +
      numField('限报门数', 'rule-limit-' + i, x.limit, '不限制') +
      field('学分上限', 'rule-credits-' + i, x.credits, '不限制', 'inputmode="decimal"') +
      '</div>' +
      (bid && !form.shared
        ? '<div class="checks">' + check('rule-full-' + i, '必须用完这个平台的分数', x.full) + '</div>'
        : '') +
      field(
        '补充说明（只提醒，不自动计算）',
        'rule-note-' + i,
        x.note,
        '如同一时间只选一门、同分随机',
        'maxlength="260"'
      ) +
      (bid
        ? '<p class="sub">投分取步长的整数倍。目标加分以预测线为准，保留余分时仍遵守课程窗口规则。</p>'
        : '') +
      '</details></section>'
    );
  }
  function draw() {
    const count = form.platforms.length,
      points = form.platforms.filter(R.isBid).length;
    const s = $('.modal-body').scrollTop;
    $('#platforms').innerHTML =
      '<div class="rules-top">' +
      dropdown(
        '平台数量',
        'rule-count',
        Array.from({ length: R.MAX_PLATFORMS }, (_, i) => opt(i + 1, i + 1 + ' 个', count)).join('')
      ) +
      (points && count > 1
        ? dropdown(
            '投分预算',
            'rule-scope',
            options({ each: '各平台独立', shared: '所有投分平台共用' }, form.shared ? 'shared' : 'each')
          )
        : '') +
      (points && form.shared ? numField('共用总分', 'rule-total', form.total) : '') +
      '</div>' +
      (points && form.shared
        ? '<div class="checks">' + check('rule-full', '共用预算必须用完', form.full) + '</div>'
        : '') +
      '<div class="platform-stack">' +
      form.platforms.map(row).join('') +
      '</div>' +
      (count < R.MAX_PLATFORMS ? b('rule-add', '再加一个平台', 'add', 'tint full') : '') +
      '<p class="sub">名称应与开课表一致。改名会同步已有班次。单平台可补全空白归属，明确写了其他名称或设有多个平台时请核对归属。已修、在修和代选不占投分。</p>';
    $('.modal-body').scrollTop = s;
  }
  function editor(preset = '', focus = '') {
    from = preset ? null : structuredClone(groups());
    if (preset === 'names') {
      const ns = [
        ...new Set(
          db()
            .courses.flatMap((c) => c.sections.map((s) => s.pool))
            .filter(Boolean)
        ),
      ].slice(0, R.MAX_PLATFORMS);
      form = R.preset('points', Math.max(1, ns.length));
      form.platforms.forEach((x, i) => {
        x.name = ns[i] || x.name;
      });
    } else form = preset ? R.preset(preset, preset === 'points' ? 2 : 1) : structuredClone(groups());
    const idx = focus ? form.platforms.findIndex((x) => x.name === focus) : -1;
    if (idx >= 0) form.platforms[idx].expanded = true;
    if (form.platforms.length === 1 && form.shared) {
      form.platforms[0].budget = form.total;
      form.platforms[0].full = form.full;
      form.shared = false;
    }
    dialog(
      '编辑选课规则',
      '<div id="platforms"></div>',
      cancel + b('rules-save', '保存规则', 'check', 'primary'),
      true,
      preset
        ? '已带入模板。请按学校要求核对各项，保存后替换原来的规则。'
        : '先填平台名称、选课方式和总分。展开每个平台可调整细节。'
    );
    draw();
    if (idx >= 0) $('#rule-' + idx).scrollIntoView({ block: 'nearest' });
  }
  function capture() {
    for (const [i, x] of form.platforms.entries()) {
      for (const k of [
        'name',
        'method',
        'budget',
        'min',
        'max',
        'step',
        'limit',
        'credits',
        'margin',
        'note',
      ]) {
        const id = 'rule-' + k + '-' + i;
        if (find(id)) x[k] = v(id);
      }
      if (find('rule-full-' + i)) x.full = find('rule-full-' + i).checked;
      x.expanded = $('#rule-' + i + ' details').open;
    }
    if (find('rule-total')) form.total = v('rule-total');
    if (find('rule-full')) form.full = find('rule-full').checked;
  }
  function resize(count) {
    capture();
    if (count < form.platforms.length) form.platforms.length = count;
    while (form.platforms.length < count) form.platforms.push(R.blank(form.platforms.length));
    if (count === 1 && form.shared) {
      form.platforms[0].budget = form.total;
      form.platforms[0].full = form.full;
      form.shared = false;
    }
    draw();
  }
  function saveRules() {
    capture();
    if (!form.shared) form.total = form.platforms.find(R.isBid)?.budget || 100;
    if (form.shared) for (const x of form.platforms) if (R.isBid(x)) x.budget = form.total;
    for (const x of form.platforms)
      if (!R.isBid(x)) {
        x.budget = 100;
        x.step = 1;
        x.min = 1;
        x.max = null;
        x.margin = 1;
        x.full = false;
      }
    const spec = R.validate(form);
    const renames = new Map();
    if (from)
      from.platforms.forEach((x, i) => {
        if (spec.platforms[i]) renames.set(R.key(x.name), spec.platforms[i].name);
      });
    change((x) => {
      x.profile.rules = spec;
      x.profile.split = !spec.shared;
      for (const c of x.courses)
        for (const s of c.sections)
          if (s.pool && renames.has(R.key(s.pool))) s.pool = renames.get(R.key(s.pool));
    }, '已保存规则，建议已重新计算');
  }
  function poolOptions(selected) {
    const r = groups(),
      current = R.resolve(r, selected);
    return (
      (r.platforms.length > 1 ? opt('', '暂未确定', selected) : '') +
      (selected && !current ? opt(selected, selected + '（未配置）', selected) : '') +
      r.platforms.map((x) => opt(x.name, R.label(x.name) + ' · ' + methodLabel(x), current?.name)).join('')
    );
  }
  function onChange(el) {
    if (!$('#platforms')) return;
    if (el.name === 'rule-count') {
      resize(+el.value);
      return;
    }
    if (el.name === 'rule-scope') {
      capture();
      form.shared = el.value === 'shared';
      draw();
      return;
    }
    if (el.name.startsWith('rule-method-')) {
      capture();
      draw();
    }
  }
  function endpoint(setup = false, entry = null) {
    if (activeDemo() && !setup) {
      toast('退出示例后再连接自己的学校');
      return;
    }
    const s = entry || p().school;
    dialog(
      setup ? '设置学校与教务入口' : '连接学校教务',
      grid(
        field('学校名称（可选）', 'school-name', s.name, '填写学校名称', 'maxlength="65"', 'span') +
          field(
            '学校公布的教务网址',
            'school-url',
            s.url,
            'https://教务系统域名/',
            'type="url" maxlength="480" spellcheck="false" autocomplete="off"',
            'span'
          )
      ) +
        '<div class="heading gap"><small>请使用固定入口，勿粘贴扫码链接或登录回调。</small>' +
        b('fill-uestc', '填入电子科技大学入口', '', 'link') +
        '</div>' +
        (setup
          ? ''
          : '<div class="checks">' + check('save-entry', '记住学校和入口，每次访问仍要重新授权') + '</div>') +
        msg(
          setup
            ? '只在本机保存学校和网址。保存不会打开网页，也不会授予读取权限。'
            : native
              ? '下一步将显示风险告知。未同意前不会打开教务网页或读取内容。'
              : '单页版无法直接读取其他网站。你可以用浏览器复制课程表，或在桌面版授权。'
        ) +
        '<p class="sub">仅支持 HTTPS 网站。部分系统需要校园网，复杂登录页或不兼容的表格请手动导入。</p>',
      (setup ? cancel : b('manual-import', '手动导入', 'import', 'left')) +
        (setup
          ? b('school-save', '保存设置', 'check', 'primary')
          : b('school-request', '查看风险告知', 'lock', 'primary'))
    );
  }
  function siteFields() {
    return R.school({ name: v('school-name'), url: v('school-url') });
  }
  function openSite(s) {
    if (activeDemo()) throw Error('示例中不连接学校');
    const site = R.school(s);
    if (!site.url) throw Error('请填入教务网址，或直接手动导入');
    expected = new URL(site.url).origin;
    lastEntry = site;
    if (native) {
      if ($('#modal').open) $('#modal').close();
      native.postMessage('request-school:' + site.url);
      return;
    }
    dialog(
      '教务访问风险告知',
      '<div class="origin">' +
        I('school', 20) +
        '<strong>' +
        h(expected) +
        '</strong></div>' +
        '<p class="text">请核对上方域名。仿冒网站可能窃取账号，请仅登录本人有权使用的学校网站，遵守学校规定。</p>' +
        '<p class="text">同意后会在默认浏览器中访问该站。单页版无法跨网站读取课程，请自行复制带表头的表格。只导入需要的列。课程、成绩和备份保存在本机，未加密。</p>' +
        '<p class="text">预览确认后才写入。识别可能出错，结果请以学校系统为准。不同意可直接手动导入。</p>' +
        '<div class="checks">' +
        check('accept-site', '我已核对域名并同意本次访问') +
        '</div>',
      b('manual-import', '不同意，手动导入') +
        b('open-external', '同意并打开', 'school', 'primary', 'disabled')
    );
  }
  function portal(kind = 'auto') {
    if (activeDemo()) {
      toast('请退出示例后再打开教务');
      return;
    }
    returnKind = kind;
    if (native && session) {
      if ($('#modal').open) $('#modal').close();
      native.postMessage('resume-school');
      return;
    }
    if (p().school.url) openSite(p().school);
    else endpoint(false);
  }
  function revoke(silent = false) {
    if (session) api.dropWatch();
    if (native && (session || expected)) native.postMessage('revoke-school');
    session = expected = '';
    lastEntry = null;
    if (!silent) {
      render();
      toast('已撤销本次读取授权。已导入的课程仍保留在本机。');
    }
  }
  function banner() {
    if (!session || activeDemo()) return '';
    return (
      '<div class="notice-bar auth-bar">' +
      I('lock', 15) +
      '<span>本次授权 · ' +
      h(session) +
      '</span>' +
      b('portal', '返回教务', '', 'link') +
      b('revoke', '撤销授权', 'close', 'link') +
      '</div>'
    );
  }
  function action(act, d) {
    switch (act) {
      case 'rules-editor':
        editor('', d.focus);
        return true;
      case 'rules-preset':
        editor(d.preset);
        return true;
      case 'rules-names':
        editor('names');
        return true;
      case 'rules-import':
        importer('rules');
        return true;
      case 'rule-add':
        resize(form.platforms.length + 1);
        find('rule-name-' + (form.platforms.length - 1)).focus();
        return true;
      case 'rules-save':
        saveRules();
        return true;
      case 'school-link':
        endpoint(true);
        return true;
      case 'fill-uestc':
        find('school-url').value = R.DEFAULT_URL;
        find('school-name').value = '电子科技大学';
        return true;
      case 'school-save': {
        const value = siteFields();
        if (value.url !== p().school.url) revoke(true);
        change((x) => {
          x.profile.school = value;
        }, '入口已保存，尚未连接学校');
        return true;
      }
      case 'portal':
        portal(find('kind')?.value || 'auto');
        return true;
      case 'school-request': {
        const site = siteFields();
        if (!site.url) throw Error('请填入教务网址，或直接手动导入');
        if (find('save-entry')?.checked)
          change((x) => {
            x.profile.school = site;
          }, '已保存网址，未保存授权');
        openSite(site);
        return true;
      }
      case 'manual-import':
        lastEntry = null;
        expected = '';
        importer(returnKind);
        return true;
      case 'open-external': {
        if (
          !native &&
          find('accept-site')?.checked &&
          lastEntry &&
          expected === new URL(lastEntry.url).origin
        ) {
          window.open(lastEntry.url, '_blank', 'noopener,noreferrer');
          lastEntry = null;
          expected = '';
          importer(returnKind);
        }
        return true;
      }
      case 'revoke':
        revoke();
        return true;
    }
    return false;
  }
  if (native)
    native.addEventListener('message', (evt) => {
      try {
        const data = evt.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'school-session') {
          if (data.origin && (!expected || activeDemo())) {
            native.postMessage('revoke-school');
            return;
          }
          if (data.origin && new URL(R.website(data.origin)).origin !== data.origin) return;
          if (session && session !== data.origin) api.dropWatch();
          session = data.origin || '';
          if (!session) expected = '';
          render();
        }
        if (data.type === 'school-manual' && !activeDemo()) {
          session = expected = '';
          importer(returnKind);
        }
        if (
          data.type === 'tables' &&
          native &&
          !activeDemo() &&
          session &&
          data.origin === session &&
          Array.isArray(data.tables) &&
          data.tables.length &&
          data.tables.length <= 12
        ) {
          if (
            !data.tables.every(
              (table) =>
                Array.isArray(table) &&
                table.length <= 3001 &&
                table.every(
                  (row) =>
                    Array.isArray(row) &&
                    row.length <= 160 &&
                    row.every((x) => typeof x === 'string' && x.length <= 550)
                )
            )
          )
            throw Error('页面表格格式不受支持，请改为手动导入');
          importer(returnKind, data.tables, session,
            typeof data.readId === 'string' && /^[a-f0-9]{32}$/.test(data.readId) ? data.readId : '');
        }
        if (data.type === 'message') toast(String(data.text));
      } catch (e) {
        fail(e);
      }
    });
  return { page, action, banner, onChange, poolOptions, portal, revoke, active: () => !!session };
};
