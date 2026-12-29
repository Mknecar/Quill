using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;
using System.Linq;
using System.Reflection;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
using System.Threading.Tasks;
namespace Quill {
    // 仅构建时运行，使用合成域名。不会打开真实网站或真实桌面窗口。
    internal static partial class AccessCheck {
        static int count;
        static string log;
        const string First="https://planner-a.example.edu/plan";
        const string Second="https://planner-b.example.edu:8443/timetable";
        static void Check(bool ok,string label) {
            if(!ok)throw new Exception(label);
            count++;
            File.AppendAllText(log,"PASS  "+label+Environment.NewLine);
        }
        static bool Blocked(Action fn){
            try{fn();return false;}
            catch(InvalidOperationException){return true;}
        }
        // 只使用隔离的临时浏览环境，所有页面请求由内存数据响应。
        static async Task CheckView(School form,SchoolAccess gate){
            const string html="<!doctype html><meta charset=utf-8><table><tr><th>Course Code</th><th>Course Title</th><th>学分</th><th>学号</th></tr><tr><td>MOCK11</td><td>本地样表</td><td>2</td><td>NO-ID</td></tr></table>";
            var browser=form.Controls.OfType<WebView2>().Single();
            var h=browser.Handle;
            await browser.EnsureCoreWebView2Async(null);
            var core=browser.CoreWebView2;
            Check(core.Profile.IsInPrivateModeEnabled,"教务窗口实际使用临时浏览环境");
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            core.WebResourceRequested+=delegate(object sender,CoreWebView2WebResourceRequestedEventArgs e){
                bool ok=e.Request.Uri==First;
                e.Response=core.Environment.CreateWebResourceResponse(
                    new MemoryStream(System.Text.Encoding.UTF8.GetBytes(ok?html:"")),ok?200:403,ok?"OK":"Offline","Content-Type: text/html; charset=utf-8");
            };
            var loaded=new TaskCompletionSource<bool>();
            core.NavigationCompleted+=delegate(object sender,CoreWebView2NavigationCompletedEventArgs e){loaded.TrySetResult(e.IsSuccess);};
            typeof(Form).GetMethod("OnShown",BindingFlags.Instance|BindingFlags.NonPublic).Invoke(form,new object[]{EventArgs.Empty});
            if(await Task.WhenAny(loaded.Task,Task.Delay(12000))!=loaded.Task)throw new Exception("本机模拟页面没有加载");
            Check(await loaded.Task&&core.Source==First,"应用原生教务窗口可载入授权来源的本地样表");
            Check(!core.Settings.IsWebMessageEnabled&&!core.Settings.AreHostObjectsAllowed&&!core.Settings.IsPasswordAutosaveEnabled,"学校窗口禁用主应用消息、宿主对象及密码保存");
            // 此监听先于窗体的完成事件注册，退出事件回调后再检查按钮。
            await Task.Yield();
            var action=form.Controls.OfType<TableLayoutPanel>().Single().Controls.OfType<Button>().Single(b=>b.Text=="读取本页");
            Check(action.Enabled,"授权页面加载后读取按钮可用");
            form.Opacity=0;form.ShowInTaskbar=false;form.Show();
            var hide=form.Controls.OfType<TableLayoutPanel>().Single().Controls.OfType<Button>().Single(b=>b.Text=="收起教务");
            await core.ExecuteScriptAsync("window.quillSessionTest=42");
            hide.PerformClick();
            Check(!form.Visible&&!gate.Closed,"收起教务保留本次授权");
            form.ResumePage();
            await Task.Delay(200);
            Check(form.Visible&&await core.ExecuteScriptAsync("window.quillSessionTest")=="42","恢复原页面不重建教务会话");
            int revision=gate.Revision;
            string result=await core.ExecuteScriptAsync(gate.Reader(Ui.Resource("reader.js"),core.Source));
            Check(result.Contains("MOCK11")&&!result.Contains("NO-ID")&&gate.Current(First,core.Source,revision),"实际 WebView2 读取脚本只返回课程列");
            await CheckFollow(form,core,action,hide,gate);
            gate.Revoke();
            Check(!gate.Current(First,core.Source,revision)&&Blocked(()=>gate.Reader(Ui.Resource("reader.js"),First)),"撤销后不接受旧页面结果");
        }
        static void RunView(string dir) {
            var gate=new SchoolAccess();
            gate.Grant(First,true);
            using(var form=new School(Path.Combine(dir,"local"),First,gate,s=>{},()=>{},()=>{})){
                var handle=form.Handle;Exception failure=null;
                form.BeginInvoke((Action)async delegate {
                    try {await CheckView(form,gate);form.Hide();await CheckQuery(dir);await CheckGridRecovery(dir);}
                    catch(Exception e){failure=e;}
                    finally{Application.ExitThread();}
                });
                Application.Run();
                if(failure!=null)throw failure;
            }
        }
        [STAThread] static int Main() {
            Ui.EnableLongPaths();
            string dir=Path.GetTempPath();log=Path.Combine(dir,"access.log");
            try {
                Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
                var scope=new SchoolAccess();
                string reader=Ui.Resource("reader.js");
                Check(!scope.CanRead(First)&&Blocked(()=>scope.Reader(reader,First)),"默认不授权，拒绝生成读取脚本");
                Check(Blocked(()=>new School(dir,First,scope,s=>{},()=>{},()=>{})),"未同意时禁止创建教务窗口");
                foreach(string bad in new[]{"http://campus.example.edu/","https://localhost/","https://127.0.0.1/","file:///tmp/sample","https://a:b@school.example.edu/","https://quill-planner.invalid/index.html","https://portal.example.edu/?year=1","https://portal.example.edu/#login","https://fake.example.edu/;jsessionid=x"}){
                    Check(!SchoolAccess.ValidStart(bad),"拒绝不受支持的地址");
                }
                Check(SchoolAccess.ValidStart(First)&&SchoolAccess.ValidStart(Second),"支持不同域名和 HTTPS 端口");
                using(var dialog=new ConsentDialog(SchoolAccess.Origin(First),false)){
                    Check(!dialog.Acknowledge.Checked&&!dialog.Allow.Enabled,"默认不勾选，确认按钮禁用");
                    Check(dialog.Manual.DialogResult==DialogResult.Cancel&&dialog.CancelButton==dialog.Manual,"取消和手动导入走拒绝分支");
                    dialog.Acknowledge.Checked=true;Check(dialog.Allow.Enabled,"主动勾选后才可同意");
                    dialog.Acknowledge.Checked=false;Check(!dialog.Allow.Enabled,"取消勾选再次阻止");
                    using(var capture=new Panel{Size=dialog.ClientSize,BackColor=dialog.BackColor}){
                        while(dialog.Controls.Count>0)capture.Controls.Add(dialog.Controls[0]);
                        capture.CreateControl();capture.PerformLayout();
                        Check(capture.Controls.Cast<Control>().All(c=>c.Right<=capture.Width&&c.Bottom<=capture.Height),"授权控件未超出面板");
                        using(var image=new Bitmap(capture.Width,capture.Height)){
                            capture.DrawToBitmap(image,capture.ClientRectangle);
                            image.Save(Path.Combine(dir,"consent.png"),ImageFormat.Png);
                        }
                    }
                }
                scope.Grant(First,false);Check(!scope.CanRead(First)&&Blocked(()=>scope.Reader(reader,First)),"拒绝后无读取能力");
                scope.Grant(First,true);
                Check(scope.CanRead(First)&&scope.CanRead("https://planner-a.example.edu/list"),"同源授权生效");
                Check(!scope.CanRead("https://planner-a.example.edu/login")&&!scope.CanRead("https://planner-a.example.edu/cas/login"),"阻止认证页面");
                Check(!scope.CanRead(Second)&&!scope.CanRead("https://planner-a.example.edu:8443/list")&&!scope.CanRead("https://planner-a.example.edu.elsewhere.org/"),"站点和端口隔离");
                Check(Blocked(()=>scope.Reader(reader,Second)),"跨站读取受阻");
                string script=scope.Reader(reader,First);
                Check(script.Contains("'https://planner-a.example.edu'")&&!script.Contains("/*ORIGIN*/"),"读取脚本绑定授权来源");
                int epoch=scope.Revision;
                Check(scope.Current(First,First,epoch)&&!scope.Current(First,First+"2",epoch),"仅接收同一页面结果");
                scope.Navigating();Check(!scope.Current(First,First,epoch),"旧请求在导航后作废");
                scope.Grant(Second,true);Check(scope.CanRead(Second)&&!scope.CanRead(First),"换站重新授权后旧域失效");
                scope.Revoke();Check(Blocked(()=>scope.Reader(reader,Second))&&!scope.CanRead(Second),"撤销立即失效");
                scope.Grant(First,true);Check(!scope.CanRead(First),"已关闭窗口不能重复使用旧授权");
                Check(!new SchoolAccess().CanRead(Second),"重开需要再次授权");
                RunView(dir);
                File.AppendAllText(log,count.ToString()+" checks passed"+Environment.NewLine);return 0;
            }catch(Exception e){File.AppendAllText(log,"ERROR "+e.ToString());return 1;}
        }
    }
}
