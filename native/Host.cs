using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly:System.Reflection.AssemblyTitle("Quill")]
namespace Quill {
    internal sealed class Planner:Form {
        const string Home="https://quill-planner.invalid/index.html";
        readonly bool test;
        readonly string root;
        readonly Label loading;
        readonly Timer timeout;
        WebView2 web;
        School school;
        Updates updates;
        bool requesting;
        bool stopped,ready;
        int stage;
        public int Result=1;
        [STAThread] static int Main(string[] args) {
            Ui.EnableLongPaths();
            bool test=args.Length==1&&args[0]=="--self-test";
            try {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                using(var session=test?null:OpenStorageLock())
                using(var app=new Planner(test)){
                    if(test){
                        // 使用独立消息循环和未显示的控件，不涉及用户的窗口或正式资料。
                        var handle=app.Handle;
                        app.BeginInvoke((Action)async delegate { await app.Start(); });
                        Application.Run();
                    } else {
                        string role=@"Local\QuillPublic_"+System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
                        bool first;
                        using(var guard=new System.Threading.Mutex(true,role,out first))
                        using(var front=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.AutoReset,role+"_front")){
                            if(!first){front.Set();return 0;}
                            var handle=app.Handle;
                            var wait=System.Threading.ThreadPool.RegisterWaitForSingleObject(front,delegate(object state,bool timed){
                                try{app.BeginInvoke((Action)app.RestoreDesk);}catch(InvalidOperationException){}
                            },null,-1,false);
                            try{Application.Run(app);}finally{wait.Unregister(null);guard.ReleaseMutex();}
                        }
                    }
                    return app.Result;
                }
            }catch(Exception ex){
                if(!test)MessageBox.Show("Quill 无法正常启动。请检查安装文件和数据目录，或等待安装结束后重试。\n"+ex.Message,Ui.Name,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                return 2;
            }
        }
        NotifyIcon tray;
        bool parked,exitNow,resumeSchool;
        string Preference { get{return Path.Combine(test?root:Path.GetDirectoryName(StoragePaths.Config(null)),"close-mode.txt");} }
        string CloseMode(){
            try{var s=File.ReadAllText(Preference);if(s=="tray"||s=="exit")return s;}catch(IOException){}catch(UnauthorizedAccessException){}
            return "";
        }
        void ShowMode(){Send("{\"type\":\"quill-close-mode\",\"mode\":\""+CloseMode()+"\"}");}
        bool ChooseMode(){
            var reply=MessageBox.Show(this,"点击主窗口 × 时，是否收起到系统托盘？\n\n是　保留当前教务窗口和授权，双击桌面图标恢复。学校仍可能要求重新登录。\n否　完全退出并结束授权，共用电脑建议选此项。\n取消　返回 Quill。\n\n以后可以在「使用指南」更改。","Quill · 关闭方式",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button3);
            if(reply==DialogResult.Cancel)return false;
            try{File.WriteAllText(Preference,reply==DialogResult.Yes?"tray":"exit");ShowMode();return true;}
            catch{MessageBox.Show(this,"无法保存偏好，请检查目录权限。将完全退出。",Ui.Name);exitNow=true;return true;}
        }
        void RestoreDesk(){
            if(IsDisposed)return;
            bool restore=parked&&resumeSchool;
            parked=false;resumeSchool=false;
            if(tray!=null)tray.Visible=false;
            if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
            Show();BringToFront();Activate();
            if(restore&&school!=null&&!school.IsDisposed)school.ResumePage();
        }
        void ParkDesk(){
            if(tray==null){
                var menu=new ContextMenuStrip();
                menu.Items.Add("打开 Quill",null,(s,e)=>RestoreDesk());
                menu.Items.Add("完全退出",null,(s,e)=>{exitNow=true;Close();});
                tray=new NotifyIcon{Icon=Icon??SystemIcons.Application,Text="Quill · 双击恢复，右键退出",ContextMenuStrip=menu};
                tray.DoubleClick+=(s,e)=>RestoreDesk();
            }
            tray.Visible=true;
            resumeSchool=school!=null&&!school.IsDisposed&&school.Visible;
            parked=true;
            if(resumeSchool)school.Hide();
            Hide();
        }
        void ClosingDesk(object sender,FormClosingEventArgs e){
            if(test||stopped||!ready||exitNow||parked||e.CloseReason!=CloseReason.UserClosing)return;
            if(requesting){e.Cancel=true;return;}
            if(CloseMode()==""&&!ChooseMode()){e.Cancel=true;return;}
            if(exitNow||CloseMode()!="tray")return;
            try{ParkDesk();e.Cancel=true;}
            catch{RestoreDesk();e.Cancel=true;MessageBox.Show(this,"无法使用托盘。请在使用指南选择完全退出。",Ui.Name);}
        }
        static FileStream OpenStorageLock(){
            string dir=Path.GetDirectoryName(StoragePaths.Config(null));
            Directory.CreateDirectory(dir);
            return new FileStream(Path.Combine(dir,"session.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.ReadWrite);
        }
        public Planner(bool selfTest) {
            test=selfTest;
            Ui.Configure(this,Ui.Name+" · 选课规划");
            MinimumSize=new Size(720,500);
            Size bounds=Screen.PrimaryScreen.WorkingArea.Size;
            ClientSize=new Size(Math.Min(1360,bounds.Width-90),Math.Min(850,bounds.Height-100));
            root=test?Path.Combine(Path.GetTempPath(),"wv-"+Guid.NewGuid().ToString("N").Substring(0,12)):
                StoragePaths.Active();
            loading=Ui.Label("正在打开 Quill…",14,true,Ui.Ink);
            loading.TextAlign=ContentAlignment.MiddleCenter;loading.Dock=DockStyle.Fill;Controls.Add(loading);
            timeout=new Timer { Interval=test?35000:25000 };
            timeout.Tick+=delegate { Problem("本地页面启动时间较长。"); };
            if(!test)Shown+=async delegate { await Start(); };
            FormClosing+=ClosingDesk;
            FormClosed+=delegate {
                timeout.Dispose();
                if(tray!=null){tray.Visible=false;tray.ContextMenuStrip.Dispose();tray.Dispose();}
                if(school!=null&&!school.IsDisposed)school.End();
            };
        }
        void Problem(string reason){
            if(stopped||IsDisposed)return;
            stopped=true;timeout.Stop();
            if(test){Result=11+stage;Application.ExitThread();return;}
            string page=Path.Combine(Ui.Base,"app","index.html");
            if(File.Exists(page)){
                if(MessageBox.Show(this,reason+"\n现在用默认浏览器打开内置离线页吗？网页版和桌面版分别保存资料。",
                    Ui.Name,MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes){
                    try{System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(page){UseShellExecute=true});}
                    catch{MessageBox.Show(this,"请用浏览器打开 "+page,Ui.Name);}
                }
            }else MessageBox.Show(this,"缺少应用文件，请重新安装。",Ui.Name);
            Close();
        }
        async Task Start() {
            try{
                timeout.Start();
                web=new WebView2 {Dock=DockStyle.Fill,DefaultBackgroundColor=Color.White};
                Controls.Add(web);
                web.CreationProperties=new CoreWebView2CreationProperties {UserDataFolder=root};
                var handle=web.Handle;
                await web.EnsureCoreWebView2Async(null);
                if(IsDisposed)return;
                stage=1;
                var core=web.CoreWebView2;
                web.AllowExternalDrop=false;
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.IsPasswordAutosaveEnabled=false;
                core.Settings.IsGeneralAutofillEnabled=false;
                core.Settings.IsStatusBarEnabled=false;
                core.Settings.AreDefaultContextMenusEnabled=false;
                core.SetVirtualHostNameToFolderMapping("quill-planner.invalid",Path.Combine(Ui.Base,"app"),CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting+=delegate(object sender,CoreWebView2NavigationStartingEventArgs e) {e.Cancel=e.Uri!=Home;if(!e.Cancel&&school!=null&&!school.IsDisposed)school.End();};
                core.NewWindowRequested+=delegate(object sender,CoreWebView2NewWindowRequestedEventArgs e){e.Handled=true;};
                core.PermissionRequested+=delegate(object sender,CoreWebView2PermissionRequestedEventArgs e){e.State=CoreWebView2PermissionState.Deny;};
                core.DownloadStarting+=Download;
                core.WebMessageReceived+=Message;
                core.NavigationCompleted+=async delegate(object sender,CoreWebView2NavigationCompletedEventArgs e){
                    try{
                        if(!e.IsSuccess){if(!ready)Problem("无法读取应用文件。");return;}
                        if(IsDisposed||core.Source!=Home)return;
                        stage=2;
                        string loaded=await core.ExecuteScriptAsync("!!document.querySelector('#view h1')&&!!document.querySelector('#side nav')");
                        if(loaded!="true"){Problem("本地页面没有加载完整。");return;}
                        ready=true;web.BringToFront();loading.Hide();
                        if(!test){
                            timeout.Stop();web.Focus();Result=0;
                            if(updates==null)updates=new Updates(this,Send);
                            updates.Status("ready");ShowMode();
                            Send(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new{type="quill-locations",program=Ui.Base,data=root}));
                            return;
                        }
                        stage=3;
                        string result=await core.ExecuteScriptAsync(@"(()=>{
                          if(!document.querySelector('#view .hero')||!window.chrome.webview||localStorage.length)return false;
                          document.querySelector('[data-act=demo]').click();
                          if(!document.querySelector('.course'))return false;
                          document.querySelector('nav [data-tab=bid]').click();
                          if(!document.querySelector('.bid-entry'))return false;
                          document.querySelector('[data-act=exit-demo]').click();
                          return !!document.querySelector('.hero')&&localStorage.length===0;
                        })()");
                        if(result!="true"){Problem("自检失败");return;}
                        stage=4;
                        Opacity=0;ShowInTaskbar=false;Show();
                        ParkDesk();
                        if(!parked||Visible||!tray.Visible)throw new IOException("tray park");
                        RestoreDesk();
                        if(parked||!Visible||tray.Visible)throw new IOException("tray restore");
                        Hide();tray.ContextMenuStrip.Dispose();tray.Dispose();tray=null;
                        await core.ExecuteScriptAsync("localStorage.setItem('quill.migration.test','fixture14')");
                        var browser=System.Diagnostics.Process.GetProcessById((int)core.BrowserProcessId);
                        web.Dispose();
                        using(browser)if(!await Task.Run(()=>browser.WaitForExit(9000)))throw new IOException("test profile busy");
                        stage=5;
                        string copy=root+"-copy";
                        StoragePaths.Transfer(root,copy);
                        using(var reader=new WebView2()){
                            Controls.Add(reader);
                            reader.CreationProperties=new CoreWebView2CreationProperties {UserDataFolder=copy};
                            var h=reader.Handle;await reader.EnsureCoreWebView2Async(null);
                            var sample=reader.CoreWebView2;
                            sample.SetVirtualHostNameToFolderMapping("quill-planner.invalid",Path.Combine(Ui.Base,"app"),CoreWebView2HostResourceAccessKind.Deny);
                            var done=new TaskCompletionSource<bool>();
                            sample.NavigationCompleted+=(o,a)=>done.TrySetResult(a.IsSuccess);
                            sample.Navigate(Home);
                            if(!await done.Task||await sample.ExecuteScriptAsync("localStorage.getItem('quill.migration.test')==='fixture14'")!="true")
                                throw new IOException("migration failed");
                        }
                        Result=0;timeout.Stop();Application.ExitThread();
                    }catch(Exception ex){
                        if(test)File.WriteAllText(Path.Combine(Path.GetTempPath(),"host-test-error.txt"),ex.ToString());
                        Problem("无法初始化页面。");
                    }
                };
                core.Navigate(Home);
            }catch(WebView2RuntimeNotFoundException){Problem("没有检测到 Microsoft Edge WebView2 运行时。");}
            catch(Exception){Problem("无法启动 WebView2，请检查运行时和本机可用空间。");}
        }
        void Download(object sender,CoreWebView2DownloadStartingEventArgs e) {
            if(test||!e.DownloadOperation.Uri.StartsWith("blob:https://quill-planner.invalid/",StringComparison.Ordinal)){e.Cancel=true;return;}
            string name=Path.GetFileName(e.ResultFilePath),ext=Path.GetExtension(name).ToLowerInvariant();
            if(ext!=".json"&&ext!=".csv"){e.Cancel=true;return;}
            var hold=e.GetDeferral();e.Handled=true;
            BeginInvoke((Action)delegate{
                try{
                    using(var save=new SaveFileDialog {FileName=name,DefaultExt=ext.Substring(1),Filter=ext==".csv"?"CSV 表格|*.csv":"个人备份|*.json",OverwritePrompt=true,RestoreDirectory=true}){
                        if(save.ShowDialog(this)==DialogResult.OK&&String.Equals(Path.GetExtension(save.FileName),ext,StringComparison.OrdinalIgnoreCase))e.ResultFilePath=save.FileName;
                        else e.Cancel=true;
                    }
                }catch{e.Cancel=true;}finally{hold.Complete();}
            });
        }
        void Send(string json){
            if(!IsDisposed&&web.CoreWebView2!=null&&web.CoreWebView2.Source==Home)
                web.CoreWebView2.PostWebMessageAsJson(json);
        }
        void Session(){
            string origin=(school==null||school.IsDisposed)?"":school.Origin;
            // Origin 已按 HTTPS + DNS 主机 + 可选端口严格校验。
            Send("{\"type\":\"school-session\",\"origin\":\""+origin+"\"}");
        }
        void HandEntry(){Send("{\"type\":\"school-manual\"}");}
        void Message(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
            if(test||e.Source!=Home||web.CoreWebView2.Source!=Home)return;
            string msg;
            try{msg=e.TryGetWebMessageAsString();}catch{return;}
            if(msg=="quill-close-mode"){if(!parked)BeginInvoke((Action)delegate{if(!IsDisposed)ChooseMode();});return;}
            if(msg=="quill-check"){if(updates!=null)updates.Check();return;}
            if(msg=="quill-download"){if(updates!=null)updates.Download();return;}
            if(msg=="revoke-school"){
                if(school!=null&&!school.IsDisposed)school.End();
                Session();return;
            }
            if(msg=="resume-school"){
                BeginInvoke((Action)delegate{
                    if(!parked&&school!=null&&!school.IsDisposed)school.ResumePage();
                    Session();
                });return;
            }
            const string startWatch="start-watch:",stopWatch="stop-watch:";
            if(msg.StartsWith(stopWatch,StringComparison.Ordinal)){
                if(school!=null&&!school.IsDisposed)school.CancelWatch(msg.Substring(stopWatch.Length));
                return;
            }
            if(msg.StartsWith(startWatch,StringComparison.Ordinal)){
                var source=school;
                if(source==null||source.IsDisposed||parked||msg.Length>2100)return;
                BeginInvoke((Action)delegate{
                    if(IsDisposed||parked||source!=school||source.IsDisposed||web.CoreWebView2.Source!=Home)return;
                    if(!source.RequestWatch(msg.Substring(startWatch.Length)))
                        Send("{\"type\":\"message\",\"text\":\"这次读取已失效或不支持跟随。请在教务窗口重新读取原表。\"}");
                });
                return;
            }
            const string prefix="request-school:";
            if(!msg.StartsWith(prefix,StringComparison.Ordinal)||requesting)return;
            string entry=msg.Substring(prefix.Length);
            if(!SchoolAccess.ValidStart(entry)){
                Send("{\"type\":\"message\",\"text\":\"请使用学校正式 HTTPS 教务入口，或手动导入表格。\"}");
                return;
            }
            if(parked)return;
            if(school!=null&&!school.IsDisposed&&school.Entry==entry){
                school.ResumePage();Session();return;
            }
            requesting=true;
            BeginInvoke((Action)delegate{
                try{
                    if(IsDisposed||web.CoreWebView2.Source!=Home)return;
                    if(school!=null&&!school.IsDisposed)school.End();
                    var permission=new SchoolAccess();
                    string origin=SchoolAccess.Origin(entry);
                    if(!ConsentDialog.Request(this,origin,false)){
                        permission.Revoke();HandEntry();return;
                    }
                    if(IsDisposed||web.CoreWebView2.Source!=Home)return;
                    permission.Grant(entry,true);
                    var window=new School(root,entry,permission,delegate(string payload) {
                        if(IsDisposed||permission.Closed||school==null||school.IsDisposed)return;
                        Send("{\"type\":\"tables\",\"origin\":\""+permission.ReadOrigin+"\",\"readId\":\""+school.ReadId+"\",\"tables\":"+payload+"}");
                        Activate();
                    },Session,HandEntry);
                    school=window;
                    window.FormClosed+=delegate{
                        permission.Revoke();
                        if(school==window){school=null;Session();}
                    };
                    // 主窗口的关闭动作可能被用户改为收起，避免 WinForms 预先关闭子窗口。
                    window.VisibleChanged+=delegate{if(!window.Visible&&!parked&&!IsDisposed&&Visible)Activate();};
                    window.Show();Session();
                }catch{
                    if(school!=null&&!school.IsDisposed)school.End();
                    Send("{\"type\":\"message\",\"text\":\"未能打开教务窗口，请改为手动导入。\"}");
                }finally{requesting=false;}
            });
        }
    }
}
