using System;
using System.Drawing;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Quill {
    internal sealed partial class School:Form {
        readonly WebView2 browser;
        readonly Label location,tip;
        readonly Button read;
        readonly Action<string> transfer;
        readonly Action changed;
        readonly Action manual;
        readonly SchoolAccess access;
        readonly string start;
        bool ready,reading,asking,initialized;
        readonly HashSet<string> visited=new HashSet<string>(StringComparer.Ordinal);
        internal string Origin {get{return access.ReadOrigin;}}
        internal string Entry {get{return start;}}
        internal void ResumePage(){
            if(IsDisposed||access.Closed)return;
            if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
            Show();BringToFront();Activate();
        }
        internal void End(){ForgetPage();access.Revoke();Close();}

        public School(string root,string entry,SchoolAccess permission,Action<string> callback,Action status,Action useManual) {
            if(!SchoolAccess.ValidStart(entry)||permission==null||permission.ReadOrigin!=SchoolAccess.Origin(entry)||permission.Closed)
                throw new InvalidOperationException("请先同意教务访问与读取风险告知。");
            start=entry;access=permission;transfer=callback;changed=status;manual=useManual;
            visited.Add(permission.ReadOrigin);
            Ui.Configure(this,"Quill  ·  学校教务");
            MinimumSize=new Size(780,500);
            Size bounds=Screen.PrimaryScreen.WorkingArea.Size;
            ClientSize=new Size(Math.Max(760,Math.Min(1380,bounds.Width-90)),Math.Max(460,Math.Min(850,bounds.Height-90)));
            var top=new TableLayoutPanel {Dock=DockStyle.Top,Height=64,ColumnCount=6,RowCount=1,Padding=new Padding(10,9,10,9),BackColor=Ui.Soft};
            var back=Ui.Button("返回",false);
            var home=Ui.Button("教务首页",false);home.Enabled=back.Enabled=false;
            var hide=Ui.Button("收起教务",false);
            var revoke=Ui.Button("撤销并关闭",false);
            read=Ui.Button("读取本页",true);read.Enabled=false;
            location=Ui.Label("正在打开已授权网站…",9.5f,true,Ui.Ink);location.Dock=DockStyle.Fill;location.AutoEllipsis=true;
            var siteTip=new ToolTip();
            int[] widths={74,102,0,107,122,120};
            for(int i=0;i<6;i++)top.ColumnStyles.Add(i==2?new ColumnStyle(SizeType.Percent,100):new ColumnStyle(SizeType.Absolute,widths[i]));
            foreach(var b in new[]{back,home,hide,revoke,read})b.Dock=DockStyle.Fill;
            top.Controls.Add(back,0,0);top.Controls.Add(home,1,0);top.Controls.Add(location,2,0);top.Controls.Add(hide,3,0);top.Controls.Add(revoke,4,0);top.Controls.Add(read,5,0);
            tip=Ui.Label("本人登录后点「读取本页」。如需跟随选课表，可在余量雷达关注班次后另行授权。",9,false,Ui.Gray);
            tip.Height=46;tip.Padding=new Padding(12,0,10,0);tip.Dock=DockStyle.Bottom;
            browser=new WebView2 {Dock=DockStyle.Fill,DefaultBackgroundColor=Color.White};
            browser.CreationProperties=new CoreWebView2CreationProperties {UserDataFolder=root+"-School",IsInPrivateModeEnabled=true};
            Controls.Add(browser);Controls.Add(tip);Controls.Add(top);
            SetupWatch();
            back.Click+=delegate{if(browser.CanGoBack)browser.GoBack();};
            home.Click+=delegate{if(browser.CoreWebView2!=null)browser.CoreWebView2.Navigate(start);};
            hide.Click+=delegate{if(!reading&&!asking)Hide();};
            revoke.Click+=delegate{End();};
            read.Click+=async delegate {await Collect();};
            FormClosing+=delegate{ForgetPage();access.Revoke();};
            FormClosed+=delegate{siteTip.Dispose();};
            Shown+=async delegate{
                if(initialized)return;
                initialized=true;
                try{
                    await browser.EnsureCoreWebView2Async(null);
                    if(IsDisposed||access.Closed)return;
                    var core=browser.CoreWebView2;
                    if(!core.Profile.IsInPrivateModeEnabled){tip.Text="临时登录环境不可用，请通过浏览器手动导入。";return;}
                    browser.AllowExternalDrop=false;
                    core.Settings.IsWebMessageEnabled=false;
                    core.Settings.AreHostObjectsAllowed=false;
                    core.Settings.IsPasswordAutosaveEnabled=false;
                    core.Settings.IsGeneralAutofillEnabled=false;
                    core.Settings.AreDevToolsEnabled=false;
                    core.PermissionRequested+=delegate(object sender,CoreWebView2PermissionRequestedEventArgs e){e.State=CoreWebView2PermissionState.Deny;};
                    core.WebResourceResponseReceived+=WatchResponse;
                    core.DownloadStarting+=delegate(object sender,CoreWebView2DownloadStartingEventArgs e){e.Cancel=true;tip.Text="如需下载文件，请使用自己的浏览器。";};
                    core.LaunchingExternalUriScheme+=delegate(object sender,CoreWebView2LaunchingExternalUriSchemeEventArgs e){e.Cancel=true;};
                    core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.Document);
                    core.WebResourceRequested+=ConfirmDocument;
                    core.NavigationStarting+=Navigating;
                    core.SourceChanged+=delegate{
                        ForgetPage();
                        access.Navigating();
                        string origin=SchoolAccess.Origin(core.Source);
                        if(origin!=null){location.Text=origin;siteTip.SetToolTip(location,origin);}
                        UpdateButton();
                    };
                    core.NavigationCompleted+=delegate(object sender,CoreWebView2NavigationCompletedEventArgs e){
                        if(IsDisposed||access.Closed)return;
                        ready=e.IsSuccess&&SchoolAccess.Origin(core.Source)!=null;
                        UpdateButton();
                        if(!ready)tip.Text="无法打开此页面。可在浏览器登录后复制课程表格。";
                        else if(SchoolAccess.Login(core.Source))tip.Text="正在登录，登录页面不能读取。请核对地址，完成学校认证。";
                        else if(!access.CanRead(core.Source))tip.Text="已切换站点。本页仅可浏览，如为真实教务页面请另行授权。";
                        else tip.Text="找到课程或平台规则表后，点「读取本页」预览。只读当前已加载部分，不自动翻页。";
                    };
                    core.NewWindowRequested+=delegate(object sender,CoreWebView2NewWindowRequestedEventArgs e){
                        e.Handled=true;
                        if(!access.Closed&&SchoolAccess.Origin(e.Uri)!=null&&e.IsUserInitiated)core.Navigate(e.Uri);
                        else tip.Text="不支持这次弹窗或外部链接，请使用浏览器复制课程表格。";
                    };
                    home.Enabled=back.Enabled=true;
                    core.Navigate(start);
                }catch{if(!IsDisposed)tip.Text="无法启动临时登录环境。请改用手动导入。";}
            };
        }
        void UpdateButton(){
            if(IsDisposed||access.Closed||browser.CoreWebView2==null)return;
            string url=browser.CoreWebView2.Source;
            read.Enabled=ready&&!asking&&!reading&&!SchoolAccess.Login(url)&&!String.IsNullOrEmpty(SchoolAccess.Origin(url));
            read.Text=access.CanRead(url)||!read.Enabled?"读取本页":"授权本站";
        }
        void Navigating(object sender,CoreWebView2NavigationStartingEventArgs e){
            ForgetPage();
            access.Navigating();ready=false;read.Enabled=false;
            string dest=SchoolAccess.Origin(e.Uri);
            if(dest==null||access.Closed){e.Cancel=true;tip.Text="已阻止非 HTTPS 或不支持的跳转。请在浏览器复制课程表。";return;}
        }
        void ConfirmDocument(object sender,CoreWebView2WebResourceRequestedEventArgs e){
            var core=browser.CoreWebView2;
            if(e.ResourceContext!=CoreWebView2WebResourceContext.Document)return;
            var dest=SchoolAccess.Origin(e.Request.Uri);
            if(!access.Closed&&dest!=null&&visited.Contains(dest))return;
            var blocked=core.Environment.CreateWebResourceResponse(new MemoryStream(),403,"Access not approved","Content-Type: text/plain");
            if(access.Closed||dest==null||asking||!Visible){e.Response=blocked;return;}
            asking=true;UpdateButton();
            var wait=e.GetDeferral();
            BeginInvoke((Action)delegate{
                using(wait){
                    bool approve=false;
                    try{
                        if(access.Closed||IsDisposed||!Visible)return;
                        string prompt="网站请求在当前窗口加载另一个站点的页面。\n\n"+dest+"\n\n请核对是否属于学校或认证服务。本次窗口允许访问此域名，不授权读取。来源不明时请选择「否」。";
                        approve=MessageBox.Show(this,prompt,"Quill · 确认跨站访问",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes&&!access.Closed;
                        if(approve)visited.Add(dest);
                    }finally{
                        if(!approve)e.Response=blocked;
                        asking=false;UpdateButton();
                    }
                }
            });
        }
        async Task Collect(){
            var core=browser.CoreWebView2;
            if(core==null||!ready||access.Closed||reading||asking||!Visible)return;
            string before=core.Source;
            if(SchoolAccess.Login(before))return;
            int revision=access.Revision;
            if(!access.CanRead(before)){
                asking=true;
                bool consent;
                try{consent=ConsentDialog.Request(this,SchoolAccess.Origin(before),true);}finally{asking=false;}
                if(!consent){End();manual();return;}
                if(access.Closed||revision!=access.Revision||core.Source!=before)return;
                access.Grant(before,true);changed();
                tip.Text="已授权此站点。请检查当前页面，再点击「读取本页」。";
                UpdateButton();return;
            }
            ForgetPage();
            reading=true;read.Enabled=false;
            try{
                string id=Guid.NewGuid().ToString("N");
                var script=access.Reader(Ui.Resource("reader.js"),before).Replace("/*BATCH*/''","'"+id+"'");
                string data=await core.ExecuteScriptAsync(script);
                if(IsDisposed||!Visible||!access.Current(before,core.Source,revision))return;
                if(data==null||data.Length<6||!data.StartsWith("[[")||data.Length>6000000){
                    tip.Text="未找到可读取的课程或规则表。请检查是否仍在登录页，或复制表格手动导入。";return;
                }
                try{batch=WatchBatch.From(data,revision,id);}catch{batch=null;}
                Hide();transfer(data);
            }catch{if(!IsDisposed)tip.Text="读取失败，未写入数据。可改用手动导入。";}
            finally{reading=false;UpdateButton();}
        }
    }
}
