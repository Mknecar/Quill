using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Drawing.Imaging;
[assembly:System.Reflection.AssemblyTitle("Quill 安装程序")]
namespace Quill {
    internal sealed class Setup:Form {
        readonly Installation installation;
        readonly bool remove;
        readonly Button primary,cancel;
        readonly CheckBox desk;
        readonly TextBox programFolder,dataFolder;
        readonly Label status;
        readonly ProgressBar progress;
        bool busy,complete;
        [STAThread] static int Main(string[] args) {
            Ui.EnableLongPaths();
            bool test=args.Length==1&&args[0]=="--self-test";
            try{
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if(test)return SelfTest();
                var app=new Installation(null);
                bool ownCopy=Installation.SameFile(Application.ExecutablePath,app.Uninstaller);
                bool remove=ownCopy||(args.Length>=1&&args[0]=="--uninstall");
                if(ownCopy){
                    // 由独立的临时副本展示卸载确认，运行中的文件不会被自身占用。
                    var copy=Path.Combine(Path.GetTempPath(),"Quill-Maintenance-"+Guid.NewGuid().ToString("N")+".exe");
                    File.Copy(Application.ExecutablePath,copy,false);
                    Process.Start(new ProcessStartInfo(copy,"--uninstall"){UseShellExecute=false,WorkingDirectory=Path.GetTempPath()});
                    return 0;
                }
                using(var dialog=new Setup(app,remove))Application.Run(dialog);
                return 0;
            }catch(Exception e){
                if(test){
                    File.WriteAllText(Path.Combine(Path.GetTempPath(),"QuillSetupTest-error.txt"),e.GetType().Name+" "+e.HResult+" "+e.Message+" "+e.StackTrace);
                    return 90;
                }
                MessageBox.Show(e.Message,Ui.Name,MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;
            }
        }
        static int SelfTest(){
            string path=Path.Combine(Path.GetTempPath(),"qc-"+Guid.NewGuid().ToString("N").Substring(0,12));
            Directory.CreateDirectory(path);
            var app=new Installation(path);
            using(var dialog=new Setup(app,false)){
                using(var panel=new Panel {Size=dialog.ClientSize,BackColor=dialog.BackColor}){
                    while(dialog.Controls.Count>0)panel.Controls.Add(dialog.Controls[0]);
                    panel.CreateControl();panel.PerformLayout();
                    using(var image=new Bitmap(panel.Width,panel.Height)){
                        panel.DrawToBitmap(image,panel.ClientRectangle);
                        image.Save(Path.Combine(path,"setup.png"),ImageFormat.Png);
                    }
                }
            }
            string keep=Path.Combine(path,"profile-test.txt");
            File.WriteAllText(keep,"test data");
            app.Apply(false,true);
            if(!app.Present||!File.Exists(app.Launcher)||!File.Exists(app.MenuLink)||!File.Exists(app.DesktopLink)||app.Warning!="")return 21;
            // 在启动前构造旧版文件，避免直接截断刚运行过的映像。
            string original=Installation.Hash(app.Launcher);
            File.WriteAllText(app.Launcher,"old test program");
            app.Apply(false,false);
            if(Installation.Hash(app.Launcher)!=original||File.Exists(app.DesktopLink)||!File.Exists(app.MenuLink)||app.Warning!="")return 23;
            var info=new ProcessStartInfo(app.Launcher,"--self-test"){UseShellExecute=false,WorkingDirectory=app.Target};
            using(var p=Process.Start(info)){
                if(!p.WaitForExit(48000)||p.ExitCode!=0)return 22;
            }
            // 对实际启动过的安装目录执行更新，仍然只走生产安装器的文件替换路径。
            app.Apply(false,true);
            if(Installation.Hash(app.Launcher)!=original||!File.Exists(app.DesktopLink)||app.Warning!="")return 27;
            using(Installation.Exclusive(app.Launcher)){
                try{app.Apply(false,true);return 24;}catch(IOException){}
            }
            // 模拟从没有目录偏好文件的 1.3 升级。仅移动自检目录内生成的配置。
            File.Move(StoragePaths.Config(path),Path.Combine(path,"first-config.bak"));
            app=new Installation(path);
            string first=app.Target,oldData=app.Data;
            string folder=Path.Combine(path,"新版 应用"),data=Path.Combine(path,"新版 数据");
            var store=Path.Combine(oldData,"EBWebView","Default","Local Storage","leveldb");
            Directory.CreateDirectory(store);File.WriteAllText(Path.Combine(store,"CURRENT"),"synthetic");
            Directory.CreateDirectory(oldData+"-School");File.WriteAllText(Path.Combine(oldData+"-School","dummy"),"ignored");
            try{app.Apply(false,true,folder,folder);return 31;}catch(IOException){}
            try{app.Apply(false,true,folder,Path.Combine(folder,"nested"));return 32;}catch(IOException){}
            string used=Path.Combine(path,"used");Directory.CreateDirectory(used);File.WriteAllText(Path.Combine(used,"other"),"keep");
            try{app.Apply(false,true,used,data);return 33;}catch(IOException){}
            try{app.Apply(false,true,folder,used);return 34;}catch(IOException){}
            using(Installation.Exclusive(app.Launcher)){
                try{app.Apply(false,true,folder,data);return 35;}catch(IOException){}
            }
            app.Apply(false,true,folder,data);
            app=new Installation(path);
            if(!app.Present||app.Target!=folder||app.Data!=data||app.Warning!=""||
                !File.Exists(Path.Combine(first,"Quill.exe"))||!File.Exists(Path.Combine(store,"CURRENT"))||
                File.ReadAllText(Path.Combine(data,"EBWebView","Default","Local Storage","leveldb","CURRENT"))!="synthetic"||
                Directory.Exists(data+"-School"))return 36;
            app.Apply(false,true);
            string nextProgram=Path.Combine(path,"仅程序"),nextData=Path.Combine(path,"仅数据");
            app.Apply(false,true,nextProgram,data);
            app=new Installation(path);
            if(app.Target!=nextProgram||app.Data!=data||!app.Present||app.Warning!="")return 37;
            using(Installation.Exclusive(Path.Combine(Path.GetDirectoryName(StoragePaths.Config(path)),"session.lock"))){
                try{app.Apply(false,true,nextProgram,nextData);return 38;}catch(IOException){}
            }
            app.Apply(false,true,nextProgram,nextData);
            app=new Installation(path);
            if(app.Target!=nextProgram||app.Data!=nextData||!app.Present||app.Warning!=""||
                File.ReadAllText(Path.Combine(nextData,"EBWebView","Default","Local Storage","leveldb","CURRENT"))!="synthetic")return 39;
            string unknown=Path.Combine(app.Target,"unknown.txt");
            File.WriteAllText(unknown,"other file");
            app.Apply(true,false);
            if(!File.Exists(Path.Combine(nextData,"EBWebView","Default","Local Storage","leveldb","CURRENT"))||app.Present||File.Exists(app.Launcher)||File.Exists(app.MenuLink)||File.Exists(app.DesktopLink)||File.ReadAllText(unknown)!="other file"||File.ReadAllText(keep)!="test data")return 25;
            try{app.Apply(false,true);return 26;}catch(IOException){}
            File.WriteAllText(Path.Combine(path,"passed.txt"),"install, launch, upgrade, lock, shortcuts, uninstall, custom locations, migration, preservation and unrelated target checks passed");
            return 0;
        }
        public Setup(Installation app,bool uninstall){
            installation=app;remove=uninstall;
            bool upgrade=!remove&&app.Present;
            Ui.Configure(this,remove?"卸载 Quill":"安装 Quill");
            FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;MinimizeBox=false;
            ClientSize=new Size(626,remove?376:506);
            var cover=new Panel{BackColor=Ui.Soft,Location=new Point(0,0),Size=new Size(626,114)};
            var logo=new PictureBox{SizeMode=PictureBoxSizeMode.Zoom,BackColor=Ui.Soft};
            using(var stream=System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("mark.ico"))
            using(var icon=new Icon(stream,64,64))logo.Image=icon.ToBitmap();
            logo.SetBounds(31,28,58,58);
            var title=Ui.Label(remove?"卸载 Quill":upgrade?"更新 Quill":Ui.Name,19,true,Ui.Ink);
            if(!remove&&!upgrade)title.Font=new Font("Georgia",23,FontStyle.Bold,GraphicsUnit.Point);
            title.SetBounds(106,16,413,46);
            var sub=Ui.Label("课程规划、时间冲突与投分建议    ·    "+Ui.Version,10,false,Ui.Gray);
            sub.SetBounds(109,60,408,28);
            cover.Controls.AddRange(new Control[]{logo,title,sub});Controls.Add(cover);
            var heading=Ui.Label(remove?"保留本机的个人规划和课程资料":upgrade?"更新当前用户的应用，保留已有资料":"仅为当前 Windows 用户安装",11,true,Ui.Ink);
            heading.SetBounds(29,131,479,30);
            if(remove){
                var path=Ui.Label(app.Target,9,false,Ui.Gray);
                path.AutoEllipsis=true;path.SetBounds(30,163,562,28);Controls.Add(path);
            }else{
                programFolder=Locations.Row(this,"安装位置",app.Target,173,626);
                dataFolder=Locations.Row(this,"数据位置 · 课程、成绩与设置",app.Data,244,626);
            }
            int offset=remove?0:130;
            desk=new CheckBox {Text="创建桌面快捷方式",Checked=!upgrade||File.Exists(app.DesktopLink),ForeColor=Ui.Ink,Font=Ui.Type(10,false),Visible=!remove};
            desk.SetBounds(32,204+offset-17,460,29);
            status=Ui.Label(remove?"只移除应用和快捷方式。请先关闭正在运行的 Quill。":"更改位置请选空目录。原资料将复制到新位置，旧文件保留。",9,false,Ui.Gray);
            status.SetBounds(30,227+offset,566,48);
            progress=new ProgressBar{Style=ProgressBarStyle.Marquee,Visible=false};
            progress.SetBounds(30,277+offset,566,5);
            cancel=Ui.Button("取消",false);cancel.SetBounds(308,305+offset,100,43);
            primary=Ui.Button(remove?"确认卸载":upgrade?"更新并打开":"安装并打开",true);
            primary.SetBounds(420,305+offset,176,43);
            Controls.AddRange(new Control[]{heading,desk,status,progress,cancel,primary});
            CancelButton=cancel;cancel.Click+=delegate{if(!busy)Close();};
            primary.Click+=async delegate {await Run();};
            FormClosing+=delegate(object s,FormClosingEventArgs e){if(busy)e.Cancel=true;};
        }
        async Task Run(){
            if(busy)return;
            if(complete){Close();return;}
            busy=true;cancel.Enabled=primary.Enabled=desk.Enabled=false;progress.Visible=true;
            status.Text=remove?"正在卸载应用…":"正在校验并安装文件…";
            bool desktop=desk.Checked;
            string program=installation.Target,data=installation.Data;
            if(!remove){
                program=programFolder.Text;data=dataFolder.Text;
                Locations.Enable(programFolder,false);Locations.Enable(dataFolder,false);
            }
            try{
                await Task.Run(delegate{installation.Apply(remove,desktop,program,data);});
                complete=true;
                status.Text=remove?"卸载完成。已保留本机规划资料。":"安装完成，正在打开 Quill。";
                if(installation.Warning!="")MessageBox.Show(this,installation.Warning,Ui.Name,MessageBoxButtons.OK,MessageBoxIcon.Information);
                if(!remove)Process.Start(new ProcessStartInfo(installation.Launcher){UseShellExecute=true,WorkingDirectory=installation.Target});
                else MessageBox.Show(this,"已卸载 Quill。本机的个人规划资料已保留。",Ui.Name,MessageBoxButtons.OK,MessageBoxIcon.Information);
                busy=false;Close();
            }catch(Exception e){
                busy=false;progress.Visible=false;primary.Enabled=cancel.Enabled=desk.Enabled=true;
                status.Text=complete?"安装完成，请从开始菜单或安装目录打开。":"操作未完成，请检查应用是否已关闭后再试。";
                if(!remove&&!complete){Locations.Enable(programFolder,true);Locations.Enable(dataFolder,true);}
                if(complete)primary.Text="关闭";
                MessageBox.Show(this,e.Message,Ui.Name,MessageBoxButtons.OK,MessageBoxIcon.Warning);
            }
        }
    }
}
