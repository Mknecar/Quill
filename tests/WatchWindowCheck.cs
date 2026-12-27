using System;
using System.Linq;
using System.IO;
using System.Text;
using Microsoft.Web.WebView2.WinForms;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Quill {
    // 仅编入隔离测试。所有 WebView2 请求由 AccessCheck 的内存样表响应。
    internal sealed partial class School {
        internal WatchList CheckList(string body){return batch.Select(body,access.Revision);}
        // 合成窗口模拟前后台切换，不依赖测试期间用户正在使用的桌面。
        internal void CheckForeground(bool active){foreground=()=>active?this:null;}
        // 只对本机截获的虚构学校测试窗口操作，不允许用于外部站点。
        internal bool CheckPrompt(string payload,bool accept){
            if(Origin!="https://planner-a.example.edu"||Opacity!=0)throw new InvalidOperationException();
            CheckForeground(true);
            bool inspected=false;
            using(var timer=new Timer{Interval=35}){
                timer.Tick+=delegate{
                    if(prompt==null||!prompt.Visible)return;
                    timer.Stop();
                    inspected=!prompt.Agree.Checked&&!prompt.Start.Enabled&&!prompt.Interval.Enabled&&prompt.Opacity==0;
                    if(accept&&inspected){prompt.Agree.Checked=true;prompt.Start.PerformClick();}
                    else prompt.DialogResult=DialogResult.Cancel;
                };
                timer.Start();
                bool handled=RequestWatch(payload);
                watchTimer.Stop();
                return inspected&&handled;
            }
        }
        internal void CheckStart(WatchList list){
            CheckForeground(true);
            Show();
            StartWatch(list,0,false,browser.CoreWebView2.Source);
            watchTimer.Stop(); // 由测试逐次推进，避免等待真实查询间隔。
        }
        internal async Task Step(){
            lastScan=-2000;
            await WatchTick();
        }
        internal void CheckPeriodic(WatchList list){
            CheckForeground(true);
            Show();
            StartWatch(list,5,false,browser.CoreWebView2.Source);
        }
        internal string WatchNote{get{return tracking==null?tip.Text:watchStatus.Text+"  ·  "+String.Join(" ",watchMeter.Text.Split('·').Take(2));}}
        internal bool CoolingDown{get{return retryAt>DateTime.UtcNow.AddSeconds(65);}}
        internal string Following{get{return tracking==null?"":watchStatus.Text;}}
        internal bool Attached{get{return tracking!=null&&watchBar.Visible;}}
    }
    internal static partial class AccessCheck {
        // 只用真实路由的外形验证识别策略。禁用 DNS 和代理，所有请求在内存中截获。
        static async Task CheckQuery(string dir){
            const string address="https://eams.uestc.edu.cn/eams/stdElectCourse!defaultPage.action";
            const string html=@"<!doctype html><meta charset=utf-8><link rel=icon href='data:,'>
                <form action='/eams/stdElectCourse!query.action'><button id=queryButton type=button>查询</button>
                <table><thead><tr><th>课程序号</th><th>课程名称</th><th>课程安排</th><th>已选/上限/剩余</th><th>操作</th></tr></thead>
                <tbody id=electableLessonList><tr><td>QA10.01</td><td>测试课</td><td>周四第一节</td><td id=n>30/30/0</td><td><button type=button id=manual>选课</button></td></tr>
                </tbody></table></form><script>
                window.runs=[];window.actions=0;window.begin=performance.now();
                document.querySelector('#manual').addEventListener('click',()=>window.actions++);
                document.querySelector('#queryButton').addEventListener('click',()=>{
                  runs.push(performance.now());
                  if(runs.length===1)setTimeout(()=>document.querySelector('#n').innerText='29/30/1',150);
                  if(runs.length===2)fetch('/test-only-limit');
                });</script>";
            var permission=new SchoolAccess();permission.Grant(address,true);
            using(var form=new School(Path.Combine(dir,"isolated-query"),address,permission,s=>{},()=>{},()=>{})){
                form.Opacity=0;form.ShowInTaskbar=false;
                var view=form.Controls.OfType<WebView2>().Single();
                view.CreationProperties.AdditionalBrowserArguments="--disable-background-networking --no-proxy-server --host-resolver-rules=\"MAP * ~NOTFOUND\"";
                var handle=view.Handle;
                await view.EnsureCoreWebView2Async(null);
                var core=view.CoreWebView2;
                core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
                int limits=0;
                core.WebResourceRequested+=delegate(object sender,CoreWebView2WebResourceRequestedEventArgs e){
                    bool ok=e.Request.Uri==address,limit=e.Request.Uri==permission.ReadOrigin+"/test-only-limit";
                    if(limit)limits++;
                    e.Response=core.Environment.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes(ok?html:"")),
                        ok?200:limit?429:403,ok?"OK":limit?"Too Many Requests":"Forbidden",
                        "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nRetry-After: 90");
                };
                var read=form.Controls.OfType<TableLayoutPanel>().Single().Controls.OfType<Button>().Single(b=>b.Text=="读取本页");
                form.Show();
                for(int i=0;i<120&&!read.Enabled;i++)await Task.Delay(40);
                Check(read.Enabled&&core.Source==address,"离线模拟已授权选课表，所有网络请求均已截获");
                read.PerformClick();
                for(int i=0;i<100&&form.Visible;i++)await Task.Delay(30);
                var picks=form.CheckList("{\"id\":\""+form.ReadId+"\",\"sheet\":0,\"choices\":[{\"row\":1,\"clear\":true}]}");
                await core.ExecuteScriptAsync("window.begin=performance.now()");
                form.CheckPeriodic(picks);
                await core.ExecuteScriptAsync("let img=new Image(); img.src='/missing.ico';document.body.appendChild(img)");
                await Task.Delay(350);
                Check(form.Attached,"同源图标返回 403 不影响正常查询");
                bool opened=false;
                string last="";
                for(int i=0;i<180&&form.Attached;i++){
                    await Task.Delay(90);
                    if(form.Following.Contains("已定位 QA10.01"))opened=true;
                    if(last!=form.WatchNote){last=form.WatchNote;File.AppendAllText(log,"TEST  "+last+Environment.NewLine);}
                }
                var times=await core.ExecuteScriptAsync("[runs.length,Math.round(runs[0]-begin),Math.round(runs[1]-runs[0])]");
                Check(await core.ExecuteScriptAsync("runs.length===2&&runs[0]-begin>=4999&&runs[1]-runs[0]>=4999")=="true","前台真实时钟不提前查询且不并发 [次数,首次毫秒,间隔毫秒] "+times);
                Check(opened&&await core.ExecuteScriptAsync("window.actions")=="0","真实计时器收到异步放位后定位，全程没有点选课");
                Check(limits==1&&!form.Attached&&form.CoolingDown,"模拟 429 使本轮停止并遵循 Retry-After");
                form.End();
            }
        }
        static async Task CheckFollow(School form,CoreWebView2 core,Button read,Button hide,SchoolAccess gate){
            const string table=@"window.actions=0;
                document.body.innerHTML='<table><tr><th>课程序号</th><th>课程名称</th><th>课程安排</th><th>已选/上限/剩余</th><th>操作</th></tr>'+
                '<tr id=first><td>LAB10.01</td><td>样例创作</td><td>周三1-2节</td><td>30/30/0</td><td><button>选课</button></td></tr>'+
                '<tr id=alt><td>LAB10.02</td><td>样例创作</td><td>周三3-4节</td><td>27/30/3</td><td><button>选课</button></td></tr></table>';
                document.addEventListener('click',()=>window.actions++);";
            const string highlight="document.querySelector('[data-quill-watch-highlight]')?.id||''";
            await core.ExecuteScriptAsync(table);
            read.PerformClick();
            for(int i=0;i<80&&form.Visible;i++)await Task.Delay(35);
            string id=form.ReadId;
            Check(!form.Visible&&id.Length==32,"读取可选表生成临时批次并收起窗口");
            string payload="{\"id\":\""+id+"\",\"sheet\":0,\"choices\":[{\"row\":1,\"clear\":true},{\"row\":2,\"clear\":true}]}";
            Check(!form.RequestWatch(payload.Replace(id,"expired"))&&!form.Visible,"无效批次不能唤起跟随窗口");
            var picks=form.CheckList(payload);
            using(var consent=new WatchConsent(gate.ReadOrigin,picks,false)){
                Check(!consent.Agree.Checked&&!consent.Start.Enabled&&!consent.Interval.Enabled&&!consent.Sound.Checked&&consent.Seconds==0,"未知学校只看本页，跟随默认未授权且静音");
                Check(consent.Controls.Cast<Control>().All(c=>c.Right<=consent.ClientSize.Width&&c.Bottom<=consent.ClientSize.Height),"跟随确认页控件未超出窗口");
            }
            using(var consent=new WatchConsent(gate.ReadOrigin,picks,true)){
                consent.Agree.Checked=true;
                Check(consent.Start.Enabled&&consent.Seconds==0,"已确认时默认仍不发起查询");
                consent.Interval.SelectedIndex=1;
                Check(!consent.Start.Enabled&&!consent.Agree.Checked&&consent.Seconds==5,"改成五秒查询需要重新授权");
            }
            Check(form.CheckPrompt(payload,false)&&!form.Visible&&!form.Attached,"拒绝跟随确认后不开始，返回清单");
            Check(form.CheckPrompt(payload,true)&&form.Visible&&form.Attached,"核对虚构学校授权后通过实际确认窗口开始跟随");
            await Task.Delay(200);
            await form.Step();
            Check(form.Attached&&await core.ExecuteScriptAsync(highlight)=="\"alt\"","原生前台定位有余量的备选班 "+form.Following);
            form.CheckForeground(false);
            await core.ExecuteScriptAsync("document.getElementById('first').cells[3].innerText='29/30/1'");
            await form.Step();
            Check(await core.ExecuteScriptAsync(highlight)=="\"alt\"","失去前台后不读取新余量、不重新定位");
            form.CheckForeground(true);
            await form.Step();
            Check(await core.ExecuteScriptAsync(highlight)=="\"first\"","首选放位时立即切回首选");
            await core.ExecuteScriptAsync("const row=document.getElementById('first');row.replaceWith(row.cloneNode(true));document.getElementById('first').removeAttribute('data-quill-watch-highlight')");
            await form.Step();
            Check(await core.ExecuteScriptAsync(highlight)=="\"first\"","同余量整行重绘后重新定位");
            await core.ExecuteScriptAsync("let box=document.body.appendChild(document.createElement('input'));box.focus()");
            await form.Step();
            Check(form.Following.Contains("暂停")&&await core.ExecuteScriptAsync(highlight)=="\"\"","输入期间不定位");
            await core.ExecuteScriptAsync("document.querySelector('input').remove()");
            await form.Step();
            Check(await core.ExecuteScriptAsync(highlight)=="\"first\""&&await core.ExecuteScriptAsync("window.actions")=="0","恢复后重画标记，未点击选课按钮");
            form.CancelWatch("old-id");
            Check(form.Attached,"过期停止请求不能影响新批次");
            hide.PerformClick();
            await Task.Delay(80);
            Check(!form.Attached&&!form.Visible&&form.ReadId==id&&await core.ExecuteScriptAsync(highlight)=="\"\"","收起停止跟随并清理标记，保留授权页面");
            form.CheckStart(picks);
            await Task.Delay(100);
            await form.Step();
            form.CancelWatch(id);
            Check(!form.Attached&&gate.CanRead(First),"停止跟随不影响手动读取权限");
            form.CheckStart(picks);
            await Task.Delay(100);
            await core.ExecuteScriptAsync("history.pushState(null,'','/changed')");
            for(int i=0;i<50&&form.ReadId.Length>0;i++)await Task.Delay(35);
            Check(form.ReadId==""&&!form.Attached&&!form.RequestWatch(payload),"同源切页使跟随和已读取批次同时失效");
        }
    }
}
