using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Text;
using System.Reflection;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Quill {
    // 仅安装给当前用户。程序目录与 WebView2 资料目录完全分开。
    internal sealed class Installation {
        const string Key=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\QuillPlanner";
        const string Product="Quill.Planner.User.1";
        const string Marker="product.id";
        const string Maintenance="QuillSetup.exe";
        static readonly string[] Files={"Quill.exe","app/index.html","guide.txt","LICENSE.txt","ThirdParty-LICENSES.txt",
            "WebView2Loader.dll","Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2-LICENSE.txt"};
        readonly bool test;
        readonly string desktop,programs;
        readonly string sandbox;
        string previous, previousData;
        internal string Target {get;private set;}
        internal string Data {get;private set;}
        internal string Launcher {get{return At("Quill.exe");}}
        internal string Uninstaller {get{return At(Maintenance);}}
        internal string DesktopLink {get{return Path.Combine(desktop,Ui.Name+".lnk");}}
        internal string MenuLink {get{return Path.Combine(programs,Ui.Name+".lnk");}}
        internal bool Present {get{return File.Exists(At(Marker))&&File.ReadAllText(At(Marker))==Product;}}
        internal string Warning="";
        internal Installation(string sandbox) {
            test=sandbox!=null;
            this.sandbox=sandbox;
            var dirs=StoragePaths.Current(sandbox);
            previous=Target=dirs[0];previousData=Data=dirs[1];
            if(test) {

                desktop=Path.Combine(sandbox,"TestDesktop");
                programs=Path.Combine(sandbox,"TestMenu");
            }else{
                string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if(String.IsNullOrEmpty(local))throw new IOException("无法定位当前用户的应用目录。");

                desktop=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                programs=Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            }
        }
        string At(string name){return Path.Combine(Target,name.Replace('/','\\'));}
        static string Hex(byte[] digest){return BitConverter.ToString(digest).Replace("-","");}
        internal static string Hash(string file){
            using(var h=SHA256.Create())using(var s=File.OpenRead(file))return Hex(h.ComputeHash(s));
        }
        static void Guard(string path){
            if((File.Exists(path)||Directory.Exists(path))&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
                throw new IOException("安装目标存在链接，已停止操作。");
        }
        internal static FileStream Exclusive(string file) {
            for(int attempt=0;;attempt++) {
                try{return File.Open(file,FileMode.Open,FileAccess.Read,FileShare.None);}
                catch(IOException e){
                    int code=e.HResult&65535;
                    if(attempt>=8||(code!=32&&code!=33))throw;
                    System.Threading.Thread.Sleep(75);
                }
            }
        }
        void Preflight(bool remove) {
            Guard(Target);Guard(At("app"));Guard(At(Marker));
            bool installed=Present;
            if(!installed&&(remove||Directory.Exists(Target)&&Directory.GetFileSystemEntries(Target).Length>0))
                throw new IOException("目标文件夹缺少 Quill 安装标记，已保留原有文件。");
            foreach(string file in Owned()){
                string path=At(file); Guard(path);
                if(Directory.Exists(path))throw new IOException("目标中存在同名文件夹，已停止处理。");
                if(File.Exists(path)){
                    try{using(Exclusive(path)){}}
                    catch(IOException){throw new IOException("请先关闭正在运行的 Quill，再重试。");}
                }
            }
        }
        static IEnumerable<string> Owned(){
            foreach(var f in Files)yield return f;
            yield return Maintenance;yield return Marker;
        }
        static void Unpack(string stage){
            var allowed=new HashSet<string>(Files,StringComparer.Ordinal);
            using(Stream stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")){
                if(stream==null)throw new InvalidDataException("安装资源不存在。");
                using(var sha=SHA256.Create()){
                    if(Hex(sha.ComputeHash(stream))!=Ui.Resource("digest.txt").Trim())throw new InvalidDataException("安装包校验失败，请重新获取文件。");
                }
                stream.Position=0;
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)){
                    foreach(var item in zip.Entries){
                        string f=item.FullName.Replace('\\','/');
                        if(!allowed.Remove(f)||item.Length>16*1024*1024)throw new InvalidDataException("安装文件清单不匹配。");
                        string dest=Path.Combine(stage,f);
                        using(var src=item.Open())using(var dst=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None))src.CopyTo(dst);
                        if(new FileInfo(dest).Length!=item.Length)throw new InvalidDataException("安装文件不完整。");
                    }
                }
            }
            if(allowed.Count!=0)throw new InvalidDataException("安装资源缺失。");
            File.Copy(Application.ExecutablePath,Path.Combine(stage,Maintenance),false);
            File.WriteAllText(Path.Combine(stage,Marker),Product,Encoding.ASCII);
        }
        // 临时目录由本次事务创建。仅清理清单内文件和确认空的文件夹。
        static void IfEmpty(string path){
            if(Directory.Exists(path)&&Directory.GetFileSystemEntries(path).Length==0)Directory.Delete(path,false);
        }
        static void FinishStage(string stage){
            foreach(string f in Owned()){
                string path=Path.Combine(stage,f);
                if(File.Exists(path))File.Delete(path);
            }
            IfEmpty(Path.Combine(stage,"app"));IfEmpty(stage);
        }
        void Swap(bool remove){
            Preflight(remove);
            string parent=Path.GetDirectoryName(Target);
            string transaction=Path.Combine(parent,"Quill-Txn-"+Guid.NewGuid().ToString("N"));
            string newer=Path.Combine(transaction,"new"),older=Path.Combine(transaction,"old");
            var saved=new List<string>();var applied=new List<string>();
            bool restored=true;
            try{
                Directory.CreateDirectory(Path.Combine(older,"app"));
                if(!remove){Directory.CreateDirectory(Path.Combine(newer,"app"));Unpack(newer);}
                Directory.CreateDirectory(At("app"));
                try{
                    foreach(string f in Owned()){
                        string dest=At(f);
                        if(File.Exists(dest)){File.Move(dest,Path.Combine(older,f));saved.Add(f);}
                        if(!remove){File.Move(Path.Combine(newer,f),dest);applied.Add(f);}
                    }
                }catch{
                    restored=false;
                    foreach(string f in applied)File.Move(At(f),Path.Combine(newer,f));
                    foreach(string f in saved)File.Move(Path.Combine(older,f),At(f));
                    restored=true;throw;
                }
            }finally{
                if(restored){
                    FinishStage(newer);FinishStage(older);IfEmpty(transaction);
                    IfEmpty(At("app"));IfEmpty(Target);
                }
            }
        }
        void Shortcut(string path,bool create){
            if(String.IsNullOrEmpty(Path.GetDirectoryName(path)))return;
            Guard(path);
            if(!create&&!File.Exists(path))return;
            if(create)Directory.CreateDirectory(Path.GetDirectoryName(path));
            Type type=Type.GetTypeFromProgID("WScript.Shell",true);
            dynamic host=Activator.CreateInstance(type);
            try{
                dynamic link=host.CreateShortcut(path);
                try{
                    if(File.Exists(path)&&!String.Equals((string)link.TargetPath,Launcher,StringComparison.OrdinalIgnoreCase)&&
                       !String.Equals((string)link.TargetPath,Path.Combine(previous,"Quill.exe"),StringComparison.OrdinalIgnoreCase)){
                        Warning="已有同名快捷方式，已保留原文件。";return;
                    }
                    if(create){
                        link.TargetPath=Launcher;
                        link.WorkingDirectory=Target;
                        link.Description=Ui.Name+" · 本地课程规划";
                        link.IconLocation=Launcher+",0";
                        link.Save();
                    }else if(File.Exists(path))File.Delete(path);
                }finally{Marshal.FinalReleaseComObject(link);}
            }finally{Marshal.FinalReleaseComObject(host);}
        }
        void Register(bool create){
            if(test)return;
            if(create){
                using(var key=Registry.CurrentUser.CreateSubKey(Key)){
                    key.SetValue("DisplayName",Ui.Name);
                    key.SetValue("DisplayVersion",Ui.Version);
                    key.SetValue("Publisher","Quill contributors");
                    key.SetValue("DisplayIcon","\""+Launcher+"\",0");
                    key.SetValue("InstallLocation",Target);
                    key.SetValue("UninstallString","\""+Uninstaller+"\" --uninstall");
                    key.SetValue("NoModify",1,RegistryValueKind.DWord);
                    key.SetValue("NoRepair",1,RegistryValueKind.DWord);
                }
            }else{
                using(var key=Registry.CurrentUser.OpenSubKey(Key)){
                    if(key==null||!String.Equals(key.GetValue("InstallLocation") as string,Target,StringComparison.OrdinalIgnoreCase))return;
                }
                Registry.CurrentUser.DeleteSubKey(Key,false);
            }
        }
        internal void Apply(bool remove,bool desk){Apply(remove,desk,Target,Data);}
        internal void Apply(bool remove,bool desk,string program,string data){
            Warning="";
            string config=StoragePaths.Config(sandbox),dir=Path.GetDirectoryName(config);
            Locations.Writable(dir);
            FileStream guard;
            try{guard=new FileStream(Path.Combine(dir,"session.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
            catch(IOException){throw new IOException("请先退出所有打开的 Quill 窗口和其他安装程序，再重试。");}
            using(guard){
                string[] now=StoragePaths.Current(sandbox);
                if(!Locations.Same(previous,now[0])||!Locations.Same(previousData,now[1]))throw new IOException("位置已更改，请重新打开安装包。");
                if(remove){Swap(true);}
                else {
                    program=Locations.Clean(program);data=Locations.Clean(data);
                    Locations.Check(program,data,previous,previousData);
                    if(Locations.Overlap(program,dir)||Locations.Overlap(program,data+"-School")||
                        Locations.Overlap(program,previousData+"-School")||Locations.Overlap(data,previousData+"-School")||
                        Locations.Overlap(data+"-School",previousData)||Locations.Overlap(data+"-School",previous))
                        throw new IOException("请避开配置目录和教务浏览器目录。");
                    if(!Locations.Same(data,previousData))Locations.Empty(data+"-School");
                    if(File.Exists(config)&&!Directory.Exists(previousData))throw new IOException("原数据目录不可用，请先恢复。");
                    if(Present)Preflight(false);
                    bool changed=!Locations.Same(program,previous);
                    if(changed)Locations.Writable(program);
                    Target=program;Data=data;
                    try{
                        Preflight(false);
                        if(!Locations.Same(previousData,Data))StoragePaths.Transfer(previousData,Data);
                        else Locations.Writable(Data);
                        Swap(false);
                        if(changed||!Locations.Same(previousData,Data)||!File.Exists(config))
                            Locations.Save(config,Target,Data);
                    }catch{Target=previous;Data=previousData;throw;}
                }
            }
            try{Shortcut(MenuLink,!remove);Shortcut(DesktopLink,!remove&&desk);}
            catch(Exception){Warning="未能更新快捷方式。请从安装目录打开程序。";}
            try{Register(!remove);}
            catch(Exception){Warning+=" 无法更新系统应用列表，可双击安装目录中的 QuillSetup.exe 进行卸载。";}
            previous=Target;previousData=Data;
        }
        internal static bool SameFile(string a,string b){
            return String.Equals(Path.GetFullPath(a),Path.GetFullPath(b),StringComparison.OrdinalIgnoreCase);
        }
    }
}
