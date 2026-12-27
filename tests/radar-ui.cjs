/* 本地离线页及模拟桌面授权，不连接真实学校。 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const url = pathToFileURL(path.resolve(process.argv[2] || 'build/index.html')).href;
const key = 'quill.planner.public.v1';
const header = ['课程序号','课程名称','任课教师','校区','课程安排','已选/上限/剩余','学号'];
const fake = [
  ['D201.01','交互设计','周老师','东校区','第1-8周 星期三7-8节 A205','30/40/10','ignored'],
  ['L314.02','文学与城市','陈老师','北校区','第1-16周 星期一1-2节','29/30/1','ignored'],
  ['M406.03','舞台美学','林老师','北校区','待排','30/35/5','ignored'],
  ['S209.04','视觉叙事','赵老师','东校区','第1-14周 星期二1-2节','41/40/-1','ignored']
];
(async()=>{
  const exe=process.env.EDGE_PATH || path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe');
  const browser=await chromium.launch({headless:true, executablePath:fs.existsSync(exe)?exe:undefined,
    args:['--disable-background-networking','--disable-extensions','--no-first-run','--disable-sync']});
  try {
    const ctx=await browser.newContext({offline:true,viewport:{width:1320,height:900}});
    const p=await ctx.newPage();
    p.setDefaultTimeout(4500);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const click=k=>p.locator('[data-act="'+k+'"]:visible').first().click();
    const read=()=>p.evaluate(k=>localStorage.getItem(k),key);
    const input=k=>p.locator('[name="'+k+'"]');
    await p.goto(url);
    await click('import');
    await input('kind').selectOption('current');
    await input('paste').fill('课程序号\t课程名称\t上课时间\nP100.01\t自然光学\t星期三 7-8 [2-12双]');
    await click('preview');
    await click('commit-import');
    const original=await read();
    await click('radar');
    await input('paste').fill([header,...fake].map(r=>r.join('\t')).join('\n'));
    await click('preview');
    await p.locator('#radar-results').waitFor();
    assert.equal(await p.locator('[data-act=commit-import]').count(),0);
    const list=p.locator('.radar-course');
    assert.equal(await list.count(),4);
    assert.match(await list.first().innerText(),/文学与城市/);
    assert.match(await list.nth(2).innerText(),/自然光学/);
    assert.doesNotMatch(await p.locator('#preview').innerText(),/ignored/);
    for(const width of [1320,768,375,320]){
      await p.setViewportSize({width,height:width>800?900:710});
      assert.ok(await p.evaluate(()=>Array.from(document.querySelectorAll('.radar-course')).every(
        x=>getComputedStyle(x).display==='grid')), '雷达行受到其他表单布局影响');
      assert.ok(await p.evaluate(()=>['dialog','.modal-body','#radar-results','.radar-course'].every(
        k=>Array.from(document.querySelectorAll(k)).every(x=>x.scrollWidth<=x.clientWidth+1))), '横向溢出 '+width);
      if(process.env.RADAR_SHOTS) await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'radar-'+width+'.png')});
    }
    await input('radar-query').fill('-东校区');
    assert.equal(await list.count(),2);
    await input('radar-targets').fill('M406');
    assert.equal(await list.count(),1);
    await click('back-preview');
    await input('paste').fill('课程序号\t课程名称\t剩余\nR001.01\t<img src=x onerror=alert()>\t1');
    await click('preview');
    assert.equal(await list.locator('img').count(),0);
    assert.match(await list.innerText(),/img src/);
    await p.keyboard.press('Escape');
    assert.equal(await read(),original);
    const site='https://courses.example.edu';
    const campus=await ctx.newPage();
    const table='<table><tr>'+header.map(v=>'<th>'+v+'</th>').join('')+'</tr>'+
      fake.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</table>';
    await campus.route('**/*', rt=>rt.fulfill({contentType:'text/html;charset=utf-8',
      body:rt.request().url().endsWith('/selected') ? '<div id="electedLessonList">'+table+'</div>' : table}));
    await campus.goto(site+'/offer');
    const script=fs.readFileSync(path.join(__dirname,'../build/reader.js'),'utf8');
    const tables=await campus.evaluate(script.replace("/*ORIGIN*/''","'"+site+"'"));
    assert.match(JSON.stringify(tables),/已选\/上限/);
    assert.doesNotMatch(JSON.stringify(tables),/学号|ignored/);
    await campus.goto(site+'/selected');
    const selected=await campus.evaluate(script.replace("/*ORIGIN*/''","'"+site+"'"));
    assert.match(JSON.stringify(selected),/交互设计/);
    assert.doesNotMatch(JSON.stringify(selected),/30\/40\/10/,'已选课表的余量不能混入补选预览');
    const desktop=await ctx.newPage();
    desktop.setDefaultTimeout(4000);
    await desktop.route('**/*',rt=>rt.fulfill({contentType:'text/html;charset=utf-8',body:fs.readFileSync(process.argv[2]||'build/index.html')}));
    await desktop.addInitScript(()=>{
      window.sent=[];
      const bridge=new EventTarget();
      bridge.postMessage=x=>window.sent.push(x);
      if(!window.chrome)window.chrome={};
      window.chrome.webview=bridge;
    });
    await desktop.goto('https://quill-planner.invalid/index.html');
    const post=data=>desktop.evaluate(d=>window.chrome.webview.dispatchEvent(new MessageEvent('message',{data:d})),data);
    await desktop.locator('[data-act=radar]').first().click();
    await desktop.locator('dialog [data-act=portal]').click();
    await desktop.locator('[name=school-url]').fill(site+'/offer');
    await desktop.locator('[data-act=school-request]').click();
    await post({type:'school-session',origin:site});
    await post({type:'tables',origin:'https://other.example.edu',tables});
    assert.equal(await desktop.locator('#radar-results').count(),0);
    const readId='b'.repeat(32);
    await post({type:'tables',origin:site,readId,tables});
    await desktop.locator('#radar-results').waitFor();
    assert.equal(await desktop.locator('.radar-course').count(),4);
    await desktop.locator('.radar-course').filter({hasText:'D201.01'}).locator('[data-act=radar-watch]').click();
    const follow=desktop.locator('[data-act=radar-follow]');
    await follow.click({timeout:2500});
    const request = await desktop.evaluate(()=>window.sent.at(-1));
    assert.ok(request.startsWith('start-watch:'));
    assert.deepEqual(JSON.parse(request.slice(12)),{id:readId,sheet:0,choices:[{row:1,clear:false}]});
    await desktop.locator('[data-act=radar-watch-remove]').click();
    assert.equal(await desktop.evaluate(()=>window.sent.at(-1)),'stop-watch:'+readId);
    assert.equal(await follow.count(),0);
    const pin=code=>desktop.locator('.radar-course').filter({hasText:code}).locator('[data-act=radar-watch]').click();
    await pin('D201.01');
    await pin('L314.02');
    await follow.click();
    await desktop.locator('[data-act=radar-watch-first]').click();
    assert.equal(await desktop.evaluate(()=>window.sent.at(-1)),'stop-watch:'+readId);
    await follow.click();
    const sorted=JSON.parse((await desktop.evaluate(()=>window.sent.at(-1))).slice(12));
    assert.deepEqual(sorted.choices.map(x=>x.row),[2,1]);
    await desktop.locator('[data-act=radar-watch-clear]').click();
    assert.equal(await desktop.evaluate(()=>window.sent.at(-1)),'stop-watch:'+readId);
    assert.equal(await follow.count(),0);
    console.log('PASS 关注真实读取批次只传行号，取消关注立即停止旧跟随');
    await desktop.locator('[data-act=return-radar]').click();
    assert.equal(await desktop.evaluate(()=>window.sent.at(-1)),'resume-school');
    await desktop.locator('[data-act=revoke]').click();
    await post({type:'tables',origin:site,tables});
    assert.equal(await desktop.locator('#radar-results').count(),0);
    assert.equal(await desktop.evaluate(k=>localStorage.getItem(k),key),null);
    console.log('PASS 授权表格读入雷达、返回教务、撤销和错误来源拦截');
    assert.deepEqual(errors,[]);
    console.log('PASS 离线补选、正式课冲突、筛选、隐私、转义、无写入和四种窗口宽度');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,440));process.exitCode=1});
