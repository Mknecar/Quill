/* 用虚构班次检查离线单页内的雷达模块。 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const url = pathToFileURL(path.resolve(process.argv[2] || 'build/index.html')).href;
const baseTime = Date.UTC(2026, 0, 1, 1);
const section = (code, left, extra = {}) => ({code, section: code+'.01', name: '虚构课程 '+code,
  campus:'北区', teacher:'甲老师', time:'第1-8周 星期二3-4节', capacity:20, used:20-left, left,
  state:'clear', detail:'', ...extra});
const rows = [section('A',0), section('B',3,{state:'check'}), section('C',1,{state:'busy'}),
  section('D',2,{state:'held'}), section('E',0), section('F',0), section('G',0), section('H',1),
  section('I',2,{name:'课程 <img src=x>',teacher:'"题<名>&'}),
  section('A',2,{section:'A.02',campus:'南区'}), section('Z',1,{section:'H.01'})];

(async()=>{
  const exe = process.env.EDGE_PATH || path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe');
  const browser = await chromium.launch({headless:true, executablePath:fs.existsSync(exe)?exe:undefined,
    args:['--disable-background-networking','--disable-extensions','--no-first-run','--disable-sync',
      '--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const ctx = await browser.newContext({offline:true,viewport:{width:1320,height:900}});
    const p = await ctx.newPage();
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url);
    await p.evaluate(()=>{
      const dialog = document.createElement('dialog');
      dialog.className = 'watch-fixture';
      dialog.innerHTML = '<div class="modal-body"><button type="button" id="keep-focus">原焦点</button><div id="watch-preview"></div></div>';
      document.body.append(dialog);
      dialog.showModal();
      document.querySelector('#keep-focus').focus();
      const h = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
      const b = (act,label,icon,cls,attrs='')=>`<button type="button" class="btn ${cls}" data-act="${act}" ${attrs}>${h(label)}</button>`;
      Object.defineProperty(navigator,'clipboard',{value:{writeText(text){ window.copiedSection=text; return Promise.resolve(); }}});
      window.renderWatchFixture = ({items,scope,capturedAt,desktop,raw})=>{
        const snapshot = raw ? SeatRadar.scan(raw,Tables.detect(raw),Model.empty(),1) :
          {items, confirmed:1, issues:[], implicit:0, outside:0, term:1};
        snapshot.items.forEach(Object.freeze);
        Object.freeze(snapshot.items);
        Object.freeze(snapshot);
        showSeatRadar(document.querySelector('#watch-preview'),snapshot,{
          h,b,scope,capturedAt,term:'虚构学期 <img src=x>',
          grid:s=>`<div class="form-grid">${s}</div>`,
          field:(label,name,value,placeholder,extra)=>`<label class="field"><span>${h(label)}</span><input name="${name}" value="${h(value)}" placeholder="${h(placeholder)}" ${extra}></label>`,
          check:(name,label)=>`<label class="check"><input name="${name}" type="checkbox">${h(label)}</label>`,
          msg:s=>`<p class="note">${h(s)}</p>`,toast:()=>{},
          follow:desktop ? watched=>{
            window.followed=watched.map(item=>({code:item.code,section:item.section,original:snapshot.items.includes(item),state:item.state}));
          } : undefined,
        });
      };
    });
    const before = await p.evaluate(()=>[Object.entries(localStorage), Object.entries(sessionStorage)]);
    const render = (items=rows, scope='dataset|school|1|file', step=0, desktop=true)=>
      p.evaluate(args=>window.renderWatchFixture(args),{items,scope,capturedAt:baseTime+step*60000,desktop});
    const action = (name, root=p)=>root.locator(`[data-act="${name}"]`);
    const input = name=>p.locator(`[name="${name}"]`);
    const cards = p.locator('.radar-course');
    const card = code=>cards.filter({has:p.getByText(code,{exact:true})}).first();
    const panel = p.locator('.radar-watch');
    const watchRows = panel.locator('.radar-watch-item');
    const watchRow = code=>watchRows.filter({has:p.getByText(code,{exact:true})}).first();
    const order = ()=>watchRows.locator('bdi').allTextContents();
    const toggle = code=>action('radar-watch',card(code)).click();

    await render();
    assert.equal(await p.locator('#keep-focus').evaluate(x=>x===document.activeElement),true);
    assert.equal(await p.locator('#watch-preview img').count(),0);
    assert.equal(await action('radar-follow').count(),0);
    await action('radar-copy',card('A.01')).click();
    assert.equal(await p.evaluate(()=>window.copiedSection),'A.01');
    for(const code of ['A.01','B.01','C.01','D.01','E.01','F.01','G.01','H.01','I.01']) await toggle(code);
    assert.equal(await watchRows.count(),9);
    assert.equal(await p.locator('#watch-preview img').count(),0);
    assert.equal(await action('radar-watch',card('I.01')).evaluate(x=>x===document.activeElement),true);
    await action('radar-watch-first',watchRow('B.01')).click();
    await action('radar-watch-up',watchRow('H.01')).click();
    await action('radar-watch-down',watchRow('H.01')).click();
    assert.deepEqual(await order(),['B.01','A.01','C.01','D.01','E.01','F.01','G.01','H.01','I.01']);
    assert.match(await panel.innerText(),/待核.*仅供参考/s);
    await action('radar-follow').click();
    assert.deepEqual(await p.evaluate(()=>window.followed),[['B','check'],['A','clear'],['E','clear'],['F','clear'],
      ['G','clear'],['H','clear'],['I','clear']].map(([code,state])=>({code,section:code+'.01',state,original:true})));
    await input('radar-watched').check();
    assert.deepEqual(await cards.locator('bdi').allTextContents(),await order());
    await input('radar-targets').fill('A A.02 B');
    await input('radar-query').fill('-南区');
    assert.deepEqual(await cards.locator('bdi').allTextContents(),['B.01','A.01']);
    await input('radar-free').check();
    assert.equal(await cards.count(),0);
    await input('radar-free').uncheck();
    await input('radar-watched').uncheck();
    await input('radar-targets').fill('A');
    await input('radar-query').fill('');
    assert.deepEqual(await cards.locator('bdi').allTextContents(),['A.02','A.01']);

    const newer = [section('A',2),section('A',2),section('B',5,{state:'check'}),rows[2],rows[3],
      section('E',4,{teacher:'乙老师'}),section('F',4,{time:'第1-8周 星期三5-6节'}),
      rows[7],section('H',3),rows[8],rows[9],rows[10]];
    await render(newer,'dataset|school|1|file',1);
    assert.match(await watchRow('A.01').innerText(),/新放位.*0.*2/s);
    assert.match(await card('A.01').innerText(),/新放位/);
    assert.match(await watchRow('B.01').innerText(),/余量变化.*3.*5/s);
    for(const code of ['E.01','F.01']) {
      assert.match(await watchRow(code).innerText(),/班次资料变化/);
      assert.doesNotMatch(await watchRow(code).innerText(),/新放位/);
    }
    assert.match(await watchRow('G.01').innerText(),/未在本表/);
    assert.match(await watchRow('H.01').innerText(),/同班数据不一致/);
    await action('radar-follow').click();
    assert.deepEqual(await p.evaluate(()=>window.followed.map(x=>x.code)),['B','A','I']);
    for(const width of [1320,768,375,320]) {
      await p.setViewportSize({width,height:width>800?900:710});
      assert.ok(await p.evaluate(()=>['.watch-fixture','.watch-fixture .modal-body','.radar-watch',
        '.radar-watch-item','.radar-course','#radar-results'].every(sel=>[...document.querySelectorAll(sel)].every(
          el=>el.scrollWidth<=el.clientWidth+1))), `雷达横向溢出 ${width}`);
      if(process.env.WATCH_SHOTS) {
        await panel.evaluate(el=>{el.closest('.modal-body').scrollTop=0;});
        await p.screenshot({path:path.join(process.env.WATCH_SHOTS,'watch-'+width+'.png')});
      }
    }
    await render(newer,'dataset|school|1|file',2);
    assert.doesNotMatch(await panel.innerText(),/新放位|余量变化/);
    assert.match(await watchRow('E.01').innerText(),/班次资料变化/);
    assert.match(await watchRow('G.01').innerText(),/未在本表/);
    await render(rows,'dataset|school|1|file',1);
    assert.match(await panel.innerText(),/表格时间早于上次对照/);
    assert.equal(await action('radar-follow').count(),0);
    await render(newer,'dataset|school|1|file',3);
    assert.doesNotMatch(await panel.innerText(),/新放位|余量变化/);

    await render(rows,'dataset|school|1|file ',3);
    assert.deepEqual(await order(),[]);
    assert.equal(await action('radar-follow').count(),0);
    await toggle('A.02');
    await render(rows,'dataset|school|1|page',4);
    assert.deepEqual(await order(),[]);
    await render(rows,'dataset|school|2|file',4);
    assert.deepEqual(await order(),[]);
    await render(rows,'dataset|school|1|file ',4,false);
    assert.deepEqual(await order(),['A.02']);
    assert.equal(await action('radar-follow').count(),0);
    await render(rows,'dataset|school|1|file',4);
    assert.equal(await watchRows.count(),9);
    assert.match(await watchRow('G.01').innerText(),/重新出现在本表/);
    assert.doesNotMatch(await watchRow('G.01').innerText(),/新放位/);
    await action('radar-watch-remove',watchRow('B.01')).click();
    assert.equal(await watchRow('B.01').count(),0);
    await toggle('A.01');
    assert.equal(await watchRow('A.01').count(),0);

    const many = Array.from({length:52},(_,i)=>section('M'+String(i).padStart(2,'0'),1));
    await render(many,'bulk');
    for(let i=0;i<20;i++) await action('radar-watch',cards.nth(i)).click();
    assert.equal(await watchRows.count(),20);
    assert.equal(await action('radar-watch',cards.nth(20)).isDisabled(),true);
    assert.equal(await cards.count(),30);
    await action('radar-more').click();
    assert.equal(await cards.count(),52);
    await action('radar-watch-clear').click();
    assert.equal(await watchRows.count(),0);
    assert.equal(await action('radar-watch',cards.nth(20)).isEnabled(),true);
    assert.equal(await action('radar-follow').count(),0);
    await render(rows,'dataset|school|1|file',5);
    await p.evaluate(()=>showSeatRadar.reset());
    assert.equal(await watchRows.count(),0);
    assert.equal(await action('radar-follow').count(),0);
    await render(rows,'dataset|school|1|file',6);
    assert.equal(await watchRows.count(),0);
    assert.equal(await action('radar-follow').count(),0);
    await render(rows,'dataset|school|1|file ',6);
    assert.equal(await watchRows.count(),0);

    const raw = [['教学班号','课程名称','剩余'],['R201.01','虚构课程一','1'],
      ['R201.01','虚构课程一','1'],['R202.01','虚构课程二','2']];
    await p.evaluate(raw=>window.renderWatchFixture({raw,scope:'native-fixture',desktop:true}),raw);
    await toggle('R201.01');
    assert.equal(await action('radar-follow').count(),0);
    await toggle('R202.01');
    await action('radar-follow').click();
    assert.deepEqual(await p.evaluate(()=>window.followed.map(x=>x.section)),['R202.01']);

    await p.locator('.watch-fixture').evaluate(el=>el.remove());
    await p.setViewportSize({width:768,height:800});
    await action('radar').first().click();
    await input('paste').fill('教学班号\t课程名称\t剩余\nS410.01\t虚构课程三\t0');
    await action('preview').click();
    await toggle('S410.01');
    await action('back-preview').click();
    await input('paste').fill('教学班号\t课程名称\t剩余\nS410.01\t虚构课程三\t1');
    await action('preview').click();
    assert.match(await watchRow('S410.01').innerText(),/新放位/);
    assert.equal(await action('radar-follow').count(),0);
    assert.deepEqual(await p.evaluate(()=>[Object.entries(localStorage),Object.entries(sessionStorage)]),before);
    assert.deepEqual(errors,[]);
    console.log('PASS 离线雷达关注、优先顺序、筛选分页、快照对照、跟随校验、清空与四种宽度');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
