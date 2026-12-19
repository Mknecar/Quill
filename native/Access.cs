using System;
using System.Drawing;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace Quill {
    // 授权只存在于本次教务窗口。网址设置、备份及网页消息均不能代替按钮确认。
    internal sealed class SchoolAccess {
        internal string ReadOrigin { get; private set; }
        internal int Revision { get; private set; }
        internal bool Closed {get;private set;}
        internal static string Origin(string input) {
            Uri u;
            if(String.IsNullOrWhiteSpace(input)||input.Length>8192||input.IndexOf('\\')>=0||
               !Uri.TryCreate(input,UriKind.Absolute,out u)||u.Scheme!=Uri.UriSchemeHttps||
               u.IsLoopback||!String.IsNullOrEmpty(u.UserInfo)||u.HostNameType!=UriHostNameType.Dns)return null;
            string host=u.IdnHost.ToLowerInvariant();
            if(!Regex.IsMatch(host,@"^[a-z0-9.-]+\.[a-z][a-z0-9-]+$")||
              Regex.IsMatch(host,@"(^|\.)(localhost|local|invalid|internal|onion|test|example)$"))return null;
            foreach(string label in host.Split('.'))
                if(label.Length<1||label.Length>63||label.StartsWith("-")||label.EndsWith("-"))return null;
            return "https://"+host+(u.IsDefaultPort?"":":"+u.Port.ToString(System.Globalization.CultureInfo.InvariantCulture));
        }
        internal static bool ValidStart(string input) {
            return input!=null&&input.Length<=480&&Origin(input)!=null&&!Regex.IsMatch(input,@"[?#@\s]|;jsessionid|;sessionid|/(?:token|ticket|callback|sso-token)(?:/|=)|%3f|%23|%40",RegexOptions.IgnoreCase);
        }
        internal static bool Login(string url){
            return Origin(url)==null||Regex.IsMatch(new Uri(url).AbsolutePath,@"/(login|sign-?in|authserver|cas/login|sso|oauth)(?:[./]|$)",RegexOptions.IgnoreCase);
        }
        internal void Grant(string url,bool agreed){
            Revision++;
            ReadOrigin=agreed&&!Closed?Origin(url):null;
        }
        internal bool CanRead(string url) {
            return !Closed&&ReadOrigin!=null&&ReadOrigin==Origin(url)&&!Login(url);
        }
        internal void Navigating(){Revision++;}
        internal void Revoke(){ Revision++; Closed=true; ReadOrigin=null; }
        internal bool Current(string start,string now,int revision){
            return !Closed&&revision==Revision&&start==now&&CanRead(now);
        }
        internal string Reader(string script, string url){
            if(!CanRead(url))throw new InvalidOperationException("本站尚未授权读取。");
            const string marker="/*ORIGIN*/''";
            if(!script.Contains(marker))throw new InvalidOperationException("读取器缺少来源检查。");
            return script.Replace(marker,"'"+ReadOrigin+"'");
        }
    }
    internal sealed class ConsentDialog:Form {
        internal readonly CheckBox Acknowledge;
        internal readonly Button Allow;
        internal readonly Button Manual;
        internal ConsentDialog(string origin,bool change) {
            if(SchoolAccess.Origin(origin)!=origin||String.IsNullOrEmpty(origin))throw new ArgumentException("需要有效 HTTPS 来源");
            Ui.Configure(this,"Quill  ·  教务访问与读取风险告知");
            FormBorderStyle=FormBorderStyle.FixedDialog;
            MinimizeBox=false;MaximizeBox=false;StartPosition=FormStartPosition.CenterParent;
            ClientSize=new Size(628,510);
            var cover=new Panel{BackColor=Ui.Soft,Dock=DockStyle.Top,Height=120};
            var heading=Ui.Label(change?"确认授权新的教务站点":"教务访问与读取风险告知",16,true,Ui.Ink);
            heading.SetBounds(26,12,580,38);
            var site=Ui.Label(origin,10,true,Ui.Blue);
            site.SetBounds(28,49,570,66);
            // 长域名完整显示，避免只露出容易被误认的前缀。
            if(origin.Length>110)site.Font=Ui.Type(8,false);
            cover.Controls.AddRange(new Control[]{heading,site});Controls.Add(cover);
            string[] lines={
              "请先核对上方域名，确认来自学校。非官方或仿冒网站可能窃取账号。只使用本人有权访问的账号，并遵守学校规定。",
              "同意后在临时窗口自行登录。登录由校方处理，Quill 不索取或导出密码和登录凭据。跳转到其他域名时会再次提示。",
              "仅在你点击「读取本页」时，提取当前可见表格中的课程、教师、成绩、绩点、平台和规则。识别可能出错，请先预览，确认后才写入本机。",
              "资料与备份未加密。Quill 不会代交、退课或将课程上传到云端。收起教务或驻留托盘会保留授权，关闭教务窗口、撤销或完全退出后结束。"
            };
            for(int i=0;i<lines.Length;i++){
                var n=Ui.Label((i+1).ToString(),11,true,Ui.Blue);
                n.SetBounds(28,135+58*i,25,23);
                var text=Ui.Label(lines[i],9.5f,false,Ui.Ink);
                text.SetBounds(55,130+58*i,545,54);
                Controls.Add(n);Controls.Add(text);
            }
            Acknowledge=new CheckBox{Checked=false,Text="我已阅读并理解上述风险，同意本次窗口访问和按需读取此站点",ForeColor=Ui.Ink,Font=Ui.Type(10,true)};
            Acknowledge.SetBounds(29,371,574,37);
            var tip=Ui.Label("不同意也可以手动导入 Excel、CSV 或粘贴表格。",9,false,Ui.Gray);
            tip.SetBounds(30,407,565,25);
            Manual=Ui.Button("不同意，手动导入",false);
            Manual.SetBounds(234,449,175,41);
            Manual.DialogResult=DialogResult.Cancel;CancelButton=Manual;
            Allow=Ui.Button(change?"授权本站":"同意并打开教务",true);
            Allow.SetBounds(421,449,177,41);
            Allow.Enabled=false;
            Allow.BackColor=Color.FromArgb(226,233,244);
            Acknowledge.CheckedChanged+=delegate{
                Allow.Enabled=Acknowledge.Checked;
                Allow.BackColor=Acknowledge.Checked?Ui.Blue:Color.FromArgb(226,233,244);
            };
            Allow.Click+=delegate {if(Acknowledge.Checked)DialogResult=DialogResult.OK;};
            Controls.AddRange(new Control[]{Acknowledge,tip,Manual,Allow});
        }
        internal static bool Request(IWin32Window owner,string origin,bool change) {
            using(var dialog=new ConsentDialog(origin,change))
                return dialog.ShowDialog(owner)==DialogResult.OK&&dialog.Acknowledge.Checked;
        }
    }
}
