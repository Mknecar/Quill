using System;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

namespace Quill {
    // 本页跟随需要重新确认。默认只读可见内容，前台查询有独立开关。
    internal sealed class WatchConsent:Form {
        internal readonly CheckBox Agree,Sound;
        internal readonly ComboBox Interval;
        internal readonly Button Start;
        internal WatchConsent(string origin,WatchList list,bool query){
            Ui.Configure(this,"Quill  ·  跟随当前教务页");
            FormBorderStyle=FormBorderStyle.FixedDialog;
            StartPosition=FormStartPosition.CenterParent;MinimizeBox=MaximizeBox=false;
            ClientSize=new Size(600,542);
            var heading=Ui.Label("只跟随这 "+list.Targets.Length+" 个班",15,true,Ui.Ink);
            heading.SetBounds(24,12,550,36);
            var domain=Ui.Label(origin,9,true,Ui.Blue);domain.SetBounds(25,49,552,54);
            if(origin.Length>105)domain.Font=Ui.Type(8,false);
            var picks=new ListBox{Font=Ui.Type(10,false),ForeColor=Ui.Ink,BackColor=Ui.Soft,
                BorderStyle=BorderStyle.None,IntegralHeight=false,HorizontalScrollbar=true,AccessibleName="按优先级排列的关注班次"};
            picks.SetBounds(26,105,548,96);
            for(int i=0;i<list.Targets.Length;i++){
                var row=list.Targets[i];
                picks.Items.Add("  "+(i+1)+"   "+row.section+"   "+row.name.Replace("\n"," ").Replace("\r"," ")+
                    (list.Clear[i]?"":"   · 时间待核，只看余量"));
            }
            var rules=Ui.Label("只在这个窗口位于前台时读可见的课程和人数。优先定位有余量、上课不冲突且有选课按钮的班。考试与资格需自行确认，选退课、验证码和提交由你操作。",10,false,Ui.Ink);
            rules.SetBounds(24,208,554,68);
            Interval=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Font=Ui.Type(10,false),AccessibleName="跟随方式"};
            Interval.SetBounds(25,292,305,32);
            Interval.Items.Add("只看本页变化，不发起查询");
            if(query)foreach(int seconds in new[]{5,15,30})Interval.Items.Add("每 "+seconds+" 秒尝试一次官网查询");
            Interval.SelectedIndex=0;Interval.Enabled=query;
            Sound=new CheckBox{Text="提示音（30 秒内最多一次）",ForeColor=Ui.Ink,Checked=false};
            Sound.SetBounds(363,287,210,36);
            var explain=Ui.Label(query?
                "校规允许时才选定时查询。按当前筛选触发查询按钮或表头回车。可核实的列表请求限流或暂时失败时，等待后在原页恢复。":
                "请用学校页面自己的查询功能更新人数。本页不支持定时查询。",9.5f,false,Ui.Gray);
            explain.SetBounds(25,321,552,50);
            Agree=new CheckBox{Text="我已核对学校规定和关注班次，同意本次跟随方式",Checked=false,ForeColor=Ui.Ink,Font=Ui.Type(10,true)};
            Agree.SetBounds(25,378,555,34);
            var note=Ui.Label("收起、最小化、换页或撤销授权都会停止跟随。",9,false,Ui.Gray);
            note.SetBounds(25,414,552,29);
            Start=Ui.Button("开始跟随",true);Start.SetBounds(413,471,162,44);
            Start.Enabled=false;Start.BackColor=Color.FromArgb(226,233,244);
            var cancel=Ui.Button("返回清单",false);cancel.SetBounds(274,471,122,44);
            cancel.DialogResult=DialogResult.Cancel;CancelButton=cancel;
            Interval.SelectedIndexChanged+=delegate{Agree.Checked=false;};
            Agree.CheckedChanged+=delegate{
                Start.Enabled=Agree.Checked;
                Start.BackColor=Agree.Checked?Ui.Blue:Color.FromArgb(226,233,244);
            };
            Start.Click+=delegate{if(Agree.Checked)DialogResult=DialogResult.OK;};
            Controls.AddRange(new Control[]{heading,domain,picks,rules,Interval,Sound,explain,Agree,note,Start,cancel});
        }
        internal int Seconds{get{return Interval.SelectedIndex<=0?0:new[]{0,5,15,30}[Interval.SelectedIndex];}}
    }

    internal sealed partial class School {
        WatchBatch batch;
        internal string ReadId{get{return batch==null?"":batch.Id;}}
        Panel watchBar;
        Label watchStatus,watchMeter;
        readonly Timer watchTimer=new Timer{Interval=230};
        readonly Stopwatch monotonic=Stopwatch.StartNew();
        Func<Form> foreground=()=>Form.ActiveForm;
        readonly JavaScriptSerializer codec=new JavaScriptSerializer{MaxJsonLength=120000,RecursionLimit=10};
        WatchList tracking;
        WatchConsent prompt;
        string watchFn,watchAddress;
        bool sounding,scanning,passiveFallback;
        int delay,watchEpoch,located=-1;
        long lastQuery=-60000,startedAt,holdUntil,lastScan=-2000;
        WatchBell bell;
#if QUILL_SILENT_TEST
        internal int SimulatedChimes;
#endif
        void Chime(){
#if QUILL_SILENT_TEST
            SimulatedChimes++;
#else
            try{System.Media.SystemSounds.Exclamation.Play();}catch{}
#endif
        }
        long retryUntil,fallbackUntil,inspectAt;
        int failures,previousNotice=-1;
        bool recovering,limitVisible;
        long Remaining {get{return Math.Max(0L,Math.Max(retryUntil,fallbackUntil)-monotonic.ElapsedMilliseconds);}}
        void SetupWatch(){
            watchBar=new Panel{Dock=DockStyle.Bottom,Height=76,BackColor=Ui.Soft,Visible=false};
            var buttons=new FlowLayoutPanel{Dock=DockStyle.Right,Width=248,Padding=new Padding(0,12,0,0),WrapContents=false};
            var list=Ui.Button("返回清单",false);list.Width=108;
            var stop=Ui.Button("停止跟随",false);stop.Width=110;
            stop.Click+=delegate{EndWatch("跟随已停止。可重新读取页面，或返回 Quill 清单。");};
            list.Click+=delegate{Hide();};
            buttons.Controls.AddRange(new Control[]{list,stop});
            var info=new Panel{Dock=DockStyle.Fill};
            watchStatus=Ui.Label("",10,true,Ui.Ink);watchStatus.AutoEllipsis=true;watchStatus.Dock=DockStyle.Top;
            watchStatus.Height=37;watchStatus.Padding=new Padding(14,5,0,0);
            watchMeter=Ui.Label("",9,false,Ui.Gray);watchMeter.AutoEllipsis=true;watchMeter.Dock=DockStyle.Fill;
            watchMeter.Padding=new Padding(14,0,0,7);
            info.Controls.Add(watchMeter);info.Controls.Add(watchStatus);
            watchBar.Controls.Add(info);watchBar.Controls.Add(buttons);Controls.Add(watchBar);
            watchTimer.Tick+=async delegate{await WatchTick();};
            Deactivate+=delegate{if(tracking!=null)Status("教务窗口离开前台，已暂停。","切回本窗口后再核对");};
            Activated+=delegate{lastScan=-2000;};
            VisibleChanged+=delegate{if(!Visible)EndWatch("已停止跟随，返回清单可重新开始。");};
            Resize+=delegate{if(WindowState==FormWindowState.Minimized)EndWatch("已最小化，跟随已停止。");};
            FormClosed+=delegate{watchTimer.Dispose();};
        }
        void Status(string text,string meter){
            if(watchStatus.Text!=text)watchStatus.Text=text;
            if(watchMeter.Text!=meter)watchMeter.Text=meter;
        }
        void ForgetPage(){
            batch=null;
            EndWatch("页面已切换，跟随已停止。请重新读取。");
        }
        internal void CancelWatch(string id){
            if(id!=""&&id==ReadId)EndWatch("已停止跟随。");
        }
        void EndWatch(string message){
            watchEpoch++;
            if(prompt!=null&&!prompt.IsDisposed)prompt.DialogResult=DialogResult.Cancel;
            if(tracking==null)return;
            tracking=null;watchTimer.Stop();recovering=false;limitVisible=false;
            string fn=watchFn;watchFn=null;
            var core=browser.IsDisposed?null:browser.CoreWebView2;
            if(core!=null&&access.CanRead(core.Source)&&access.CanRead(watchAddress)){
                ClearWatch(core,fn);
            }
            watchAddress=null;
            if(!IsDisposed&&!Disposing){
                watchBar.Visible=false;tip.Visible=true;
                tip.Text=message;
                UpdateButton();
            }
        }
        static async void ClearWatch(CoreWebView2 core,string fn){
            try{await core.ExecuteScriptAsync(fn+"({mode:'clear'})");}catch{}
        }
        bool StillHere(WatchBatch ticket){
            return ticket!=null&&batch==ticket&&!IsDisposed&&!Disposing&&!access.Closed&&
                ticket.Revision==access.Revision&&!browser.IsDisposed&&browser.CoreWebView2!=null&&
                ready&&!reading&&!asking&&access.CanRead(browser.CoreWebView2.Source);
        }
        internal bool RequestWatch(string message){
            var ticket=batch;
            if(!StillHere(ticket)||prompt!=null||tracking!=null)return false;
            WatchList selected;
            try{selected=ticket.Select(message,access.Revision);}catch{return false;}
            string url=browser.CoreWebView2.Source;
            ResumePage();
            try{
                if(!StillHere(ticket)||url!=browser.CoreWebView2.Source)return false;
                using(var dialog=new WatchConsent(access.ReadOrigin,selected,WatchPolicy.QuerySupported(url)&&Remaining==0)){
                    dialog.ShowInTaskbar=false;
                    dialog.Opacity=Opacity;
                    prompt=dialog;
                    try{
                        if(dialog.ShowDialog(this)!=DialogResult.OK||!dialog.Agree.Checked){
                            if(!IsDisposed)Hide();
                            return true;
                        }
                        if(!StillHere(ticket)||url!=browser.CoreWebView2.Source||!Visible||WindowState==FormWindowState.Minimized)return false;
                        StartWatch(selected,dialog.Seconds,dialog.Sound.Checked,url);
                    }finally{prompt=null;}
                }
                return true;
            }catch{EndWatch("无法跟随本页。请重新读取或手动核对。");return false;}
        }
        void StartWatch(WatchList list,int seconds,bool sound,string url){
            watchFn=access.Reader(Ui.Resource("watch.js"),url);
            watchAddress=url;tracking=list;
            sounding=sound;delay=seconds;passiveFallback=false;pending=false;
            bell=new WatchBell();recovering=limitVisible=false;previousNotice=-1;failures=0;inspectAt=0;
            startedAt=monotonic.ElapsedMilliseconds;lastScan=-2000;holdUntil=0;
            watchEpoch++;located=-1;
            tip.Visible=false;watchBar.Visible=true;
            Status("正在核对关注班次…","前台跟随 · 选课和提交由你完成");
            watchTimer.Start();
        }
        bool Active(int epoch){
            return epoch==watchEpoch&&tracking!=null&&StillHere(batch)&&Visible&&
                WindowState!=FormWindowState.Minimized&&foreground()==this&&
                browser.CoreWebView2.Source==watchAddress;
        }
        void WatchResponse(object sender,CoreWebView2WebResourceResponseReceivedEventArgs e){
            if(IsDisposed||access.Closed||(tracking==null&&lastQuery<0&&prompt==null))return;
            try{
                int code=e.Response.StatusCode;
                if(code!=429&&code!=401&&code!=403&&(code<500||code>599))return;
                if(SchoolAccess.Origin(e.Request.Uri)!=access.ReadOrigin)return;
                // 同站的图标、字体加载失败不代表课程列表请求失败。限流始终执行。
                if(code!=429){
                    string dest="";
                    try{dest=e.Request.Headers.GetHeader("Sec-Fetch-Dest");}catch{}
                    if(WatchPolicy.StaticAsset(dest,e.Request.Uri))return;
                }
                if(code==401||code==403){
                    EndWatch("学校要求重新认证或拒绝访问。请本人核对后重新读取。");return;
                }
                int seconds=WatchPolicy.RetrySeconds(Header(e.Response.Headers,"Retry-After"),
                    Header(e.Response.Headers,"Date"),DateTimeOffset.UtcNow);
                // 与选退课无关的、可确认的同站只读名单请求才允许等候恢复。
                if(MayRecover()&&WatchPolicy.ListRead(e.Request.Uri,e.Request.Method)&&
                    (code==429||code==500||code==502||code==504||code==503&&seconds>=0)){
                    WaitForList(code,seconds);
                    return;
                }
                if(seconds>=0)retryUntil=Math.Max(retryUntil,monotonic.ElapsedMilliseconds+seconds*1000L);
                else fallbackUntil=Math.Max(fallbackUntil,monotonic.ElapsedMilliseconds+60000L);
                EndWatch("学校返回 "+code+"，无法确认可以安全重查，已停止跟随。");
            }catch(InvalidOperationException){}catch(System.Runtime.InteropServices.COMException){}
        }
        static string Header(CoreWebView2HttpResponseHeaders headers,string field){
            try{return headers.GetHeader(field);}
            catch(ArgumentException){return null;}
            catch(InvalidOperationException){return null;}
            catch(System.Runtime.InteropServices.COMException){return null;}
        }
        bool MayRecover(){
            return tracking!=null&&delay>0&&!passiveFallback&&StillHere(batch)&&
                browser.CoreWebView2.Source==watchAddress&&WatchPolicy.QuerySupported(watchAddress);
        }
        void WaitForList(int code,int seconds){
            long now=monotonic.ElapsedMilliseconds;
            if(seconds>=0)retryUntil=Math.Max(retryUntil,now+seconds*1000L);
            else if(code==429)fallbackUntil=Math.Max(fallbackUntil,now+60000L);
            if(code!=429){
                failures=Math.Min(failures+1,4);
                int pause=failures==4?60:5<<(failures-1);
                retryUntil=Math.Max(retryUntil,now+pause*1000L);
            }
            // 作废可能晚到的旧脚本回执。恢复只能通过核实后的页面控件，不重发原请求。
            watchEpoch++;recovering=true;pending=true;inspectAt=0;
            located=-1;
            Status(code==429?"学校限制查询，已暂停。":"学校列表暂不可用，已暂停。",
                "等待期间不查询、不定位。回到前台后自动核对。");
        }
        void ObserveLimit(int seconds){
            if(!MayRecover()){
                if(seconds<0)fallbackUntil=Math.Max(fallbackUntil,monotonic.ElapsedMilliseconds+60000L);
                else retryUntil=Math.Max(retryUntil,monotonic.ElapsedMilliseconds+seconds*1000L);
                EndWatch("学校限制查询，已停止跟随。请按页面提示处理。");return;
            }
            if(!recovering)WaitForList(429,seconds);
            if(!limitVisible||seconds>previousNotice){
                // 相同静态提示不重复计时。新的明确秒数可以替代默认值，不能缩短校方的响应头期限。
                if(seconds>=0){
                    fallbackUntil=0;
                    retryUntil=Math.Max(retryUntil,monotonic.ElapsedMilliseconds+seconds*1000L);
                }else if(Remaining==0)fallbackUntil=monotonic.ElapsedMilliseconds+60000L;
            }
            previousNotice=seconds;limitVisible=true;
        }
        async Task ResumeList(int epoch){
            if(!MayRecover()||!Active(epoch))return;
            long now=monotonic.ElapsedMilliseconds;
            if(now<inspectAt)return;
            inspectAt=now+650;
            // 等待期间只检查原页面的提示、焦点和来源，不能把旧位重新标绿。
            var check=await CheckPage(epoch,"hold");
            if(check==null)return;
            if(check.state=="limit")ObserveLimit(check.seconds??-1);
            else{
                limitVisible=false;previousNotice=-1;
                if(Blocked(check))return;
                if(check.state!="held")throw new InvalidOperationException();
            }
            long seconds=(Remaining+999)/1000;
            if(seconds>0||limitVisible||!DueNow()){
                Status(seconds>0?"已暂停查询，至少再等 "+seconds+" 秒。":
                    limitVisible?"仍有学校限流提示，等待解除。":"正在等待原查询间隔。",
                    "保留本次关注，恢复前不显示旧余量。");return;
            }
            if(!Active(epoch))return;
            await QueryList(epoch,true);
        }
        async Task QueryList(int epoch,bool retry){
            if(!Active(epoch)||!DueNow())return;
            lastQuery=monotonic.ElapsedMilliseconds;
            var response=await CheckPage(epoch,retry?"retry":"refresh");
            lastQuery=monotonic.ElapsedMilliseconds;
            if(response==null)return;
            if(response.state=="unsupported"&&!retry){
                passiveFallback=true;delay=0;lastScan=-2000;
                Status("仅跟随当前页面",ModeText());return;
            }
            if(Blocked(response))return;
            if(response.state!="queried")throw new InvalidOperationException();
            recovering=false;pending=true;limitVisible=false;
            Status("已请求查询，正在等待学校更新表格。","核对新结果后再提示");
        }
        async Task<WatchReply> CheckPage(int epoch,string mode,int index=-1,int left=0){
            if(!Active(epoch))return null;
            string request=codec.Serialize(new{mode,managed=delay>0,targets=tracking.Targets,index,left,marked=located,binding=new{id=ReadId,sheet=tracking.Sheet}});
            string reply=await browser.CoreWebView2.ExecuteScriptAsync(watchFn+"("+request+")");
            if(!Active(epoch))return null;
            if(String.IsNullOrEmpty(reply)||reply.Length>16384)throw new InvalidOperationException();
            var result=codec.Deserialize<WatchReply>(reply);
            if(result==null)throw new InvalidOperationException();
            return result;
        }
        bool Blocked(WatchReply result){
            if(result==null)return true;
            switch(result.state){
                case "interacting":
                    Status("输入或确认期间暂停查询和定位。","请在学校页面自行完成操作");return true;
                case "pending":
                    Status("正在等学校更新表格…","等结果确认后再核对，不重复查询");return true;
                case "changed":
                    Status("表格刚刚变动，正在重新核对。","尚未确认");return true;
                case "inactive":
                    Status("当前不在可选课程页。","切回原页签后自动核对，不会代你切页。");return true;
                case "limit":ObserveLimit(result.seconds??-1);return true;
                case "unavailable":EndWatch("学校限制查询或服务暂不可用，已停止跟随。请等学校恢复。");return true;
                case "login":EndWatch("学校需要重新认证，已停止跟随。请本人登录并重新读取。");return true;
                case "closed":EndWatch("当前轮次未开放或已结束，已停止跟随。");return true;
                case "sourceChanged":ForgetPage();return true;
                case "unsupported":EndWatch("未识别到可跟随的班次表。请手动查询或更换表格后读取。");return true;
            }
            return false;
        }

        // 只观察可见页面的重绘，不开学校到宿主的消息通道。离开后观察器自行释放。
        const string Pulse=@"(()=>{
          const site=/*ORIGIN*/'';
          if(!site||location.origin!==site)return false;
          const pages=[document],k=Symbol.for('quill.bell.pulse');
          let changed=false;
          for(let i=0;i<pages.length&&i<12;i++){
            const d=pages[i],w=d.defaultView;
            for(const f of d.querySelectorAll('iframe,frame'))try{
              const c=f.contentDocument;
              if(c&&pages.length<12&&c.location.origin===site&&f.getClientRects().length&&!pages.includes(c))pages.push(c);
            }catch{}
            let obj=d[k];
            if(!obj){
              obj=d[k]={changed:true};
              obj.observer=new w.MutationObserver(()=>obj.changed=true);
              obj.observer.observe(d,{subtree:true,childList:true,characterData:true,attributes:true,
                  attributeFilter:['disabled','hidden','aria-selected','aria-hidden','aria-disabled','aria-busy','open','inert','style','class']});
            }
            if(obj.changed){changed=true;obj.changed=false}
            w.clearTimeout(obj.timer);
            obj.timer=w.setTimeout(()=>{obj.observer.disconnect();delete d[k]},3500);
          }
          return changed
        })()";

        bool DueNow(){
            return delay>0&&Remaining==0&&monotonic.ElapsedMilliseconds>=holdUntil&&
                WatchPolicy.Due(monotonic.ElapsedMilliseconds,Math.Max(startedAt,lastQuery),delay);
        }
        string ModeText(){
            if(passiveFallback)return "未识别安全的查询入口，请手动更新";
            return delay>0?"每 "+delay+" 秒尝试查询":"只看本页变化，请自行刷新";
        }
        bool pending;
        async Task WatchTick(){
            if(scanning||tracking==null)return;
            int epoch=watchEpoch;
            if(!Active(epoch))return;
            scanning=true;
            try{
                if(recovering){await ResumeList(epoch);return;}
                if(!pending&&!DueNow()&&monotonic.ElapsedMilliseconds-lastScan<1200){
                    string changed=await browser.CoreWebView2.ExecuteScriptAsync(access.Reader(Pulse,watchAddress));
                    if(changed!="true"||!Active(epoch))return;
                }
                var sample=await CheckPage(epoch,"scan");
                if(sample==null)return;
                lastScan=monotonic.ElapsedMilliseconds;
                pending=sample.state=="pending"||sample.state=="interacting"||sample.state=="changed";
                if(Blocked(sample))return;
                if(sample.state!="ok")throw new InvalidOperationException();
                failures=0;
                int best=tracking.Best(sample.items);
                var hit=sample.items.FirstOrDefault(r=>r.index==best);
                if(best>=0&&(located!=best||sample.markLost)){
                    var moved=await CheckPage(epoch,"locate",best,hit.left.Value);
                    if(moved==null||Blocked(moved))return;
                    if(moved.state!="located"||tracking.Best(moved.items)!=best||moved.items.Length!=1||
                        moved.items[0].left!=hit.left)throw new InvalidOperationException();
                    // 刷新可能原样重建整张表。重画高亮，但同一班仍有余量时不重复响铃。
                    if(located!=best)holdUntil=monotonic.ElapsedMilliseconds+2500;
                    located=best;
                }else if(best<0&&sample.items.Any(r=>r.index==located))located=-1;
                if(sounding&&bell.OnReading(best,sample.items,monotonic.ElapsedMilliseconds))Chime();
                string fraction="本页核对 "+sample.items.Length+"/"+tracking.Targets.Length+" 班";
                int available=sample.items.Count(x=>x.left>0);
                string note=best>=0?"已定位 "+tracking.Targets[best].section+"  ·  余 "+hit.left+"  ·  请自行核对并选课":
                    sample.items.Length==0?"本页未核到关注班，请核对筛选条件或重新读取":
                    available>0?"有余量，时间或可选状态待核对":"本页已核班次暂时没有余量";
                Status(note,fraction+"  ·  "+ModeText()+"  ·  "+DateTime.Now.ToString("HH:mm:ss"));
                if(sample.items.Length==0){
                    holdUntil=monotonic.ElapsedMilliseconds+1200;
                    return;
                }
                if(!DueNow()||!Active(epoch)||!WatchPolicy.QuerySupported(watchAddress))return;
                await QueryList(epoch,false);
            }catch{
                if(epoch==watchEpoch)EndWatch("读取没有完成，已停止跟随。请在学校页面重新核对。");
            }finally{scanning=false;}
        }
    }
}
