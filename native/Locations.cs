using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Text;
using System.Security.Cryptography;

internal static class Locations {
    public static string Clean(string path) {
        if(String.IsNullOrWhiteSpace(path)||!System.Text.RegularExpressions.Regex.IsMatch(path,@"^[a-zA-Z]:[\\/]")||
           path.Substring(2).IndexOf(':')>=0)throw new IOException("请选择本地磁盘中的专用文件夹。");
        foreach(string part in path.Substring(3).Split('\\','/')){
            if(part.Length!=0&&(part.EndsWith(".")||part.EndsWith(" ")||part.IndexOfAny(Path.GetInvalidFileNameChars())>=0))
                throw new IOException("路径包含无效字符或相对目录。");
        }
        string p=Path.GetFullPath(path).TrimEnd('\\');
        if(p.Length<=3||File.Exists(p))throw new IOException("不能使用盘符根目录或现有文件。");
        var drive=new DriveInfo(Path.GetPathRoot(p));
        if(!drive.IsReady||drive.DriveType!=DriveType.Fixed)throw new IOException("请选择可用的本地固定磁盘。");
        for(var d=new DirectoryInfo(p);d!=null;d=d.Parent){
            if((d.Exists||File.Exists(d.FullName))&&(File.GetAttributes(d.FullName)&FileAttributes.ReparsePoint)!=0)
                throw new IOException("不能使用链接或重定向目录。");
        }
        return p;
    }
    public static bool Same(string a,string b){return String.Equals(a.TrimEnd('\\'),b.TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);}
    public static bool Overlap(string a,string b){
        a=a.TrimEnd('\\')+"\\";b=b.TrimEnd('\\')+"\\";
        return a.StartsWith(b,StringComparison.OrdinalIgnoreCase)||b.StartsWith(a,StringComparison.OrdinalIgnoreCase);
    }
    public static void Empty(string path){
        if(Directory.Exists(path)&&Directory.GetFileSystemEntries(path).Length!=0)
            throw new IOException("请选择空目录，原文件不会被覆盖。\n"+path);
    }
    public static void Check(string program,string data,string oldProgram,string oldData){
        program=Clean(program);data=Clean(data);
        if(Overlap(program,data))throw new IOException("程序目录和数据目录要分开，不能互相包含。");
        foreach(var pair in new[]{new[]{program,oldProgram},new[]{data,oldData}}){
            if(Same(pair[0],pair[1]))continue;
            if(Overlap(pair[0],oldProgram)||Overlap(pair[0],oldData))
                throw new IOException("新位置不能和原目录重叠，请另选空文件夹。");
            Empty(pair[0]);
        }
    }
    public static void Writable(string path){
        Directory.CreateDirectory(Clean(path));
        using(var f=new FileStream(Path.Combine(path,Guid.NewGuid().ToString("N")+".tmp"),FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose))f.WriteByte(1);
    }
    public static string[] Read(string config,string program,string data){
        if(!File.Exists(config))return new[]{program,data};
        var lines=File.ReadAllLines(config);
        if(lines.Length!=2)throw new IOException("位置记录损坏，请检查备份。");
        return new[]{Clean(lines[0]),Clean(lines[1])};
    }
    public static void Save(string config,string program,string data){
        Writable(Path.GetDirectoryName(config));
        string tmp=config+"."+Guid.NewGuid().ToString("N");
        File.WriteAllLines(tmp,new[]{Clean(program),Clean(data)},new UTF8Encoding(false));
        if(File.Exists(config))File.Replace(tmp,config,config+".previous");else File.Move(tmp,config);
    }
    public static string Digest(string f){
        using(var sha=SHA256.Create())using(var s=File.Open(f,FileMode.Open,FileAccess.Read,FileShare.Read))return BitConverter.ToString(sha.ComputeHash(s));
    }
    public static void Copy(string src,string dst){
        if((File.GetAttributes(src)&FileAttributes.ReparsePoint)!=0)throw new IOException("不能复制链接文件。");
        Directory.CreateDirectory(Path.GetDirectoryName(dst));
        File.Copy(src,dst,false);
        if(Digest(src)!=Digest(dst))throw new IOException("复制后校验失败，仍使用原路径。");
    }
    public static void Tree(string from,string to){
        if((File.GetAttributes(from)&FileAttributes.ReparsePoint)!=0)throw new IOException("不能复制链接目录。");
        Directory.CreateDirectory(to);
        foreach(string path in Directory.GetFiles(from))Copy(path,Path.Combine(to,Path.GetFileName(path)));
        foreach(string path in Directory.GetDirectories(from))Tree(path,Path.Combine(to,Path.GetFileName(path)));
    }
    public static TextBox Row(Form form,string label,string initial,int y,int width){
        var title=new Label{Text=label,Font=new Font("Microsoft YaHei UI",10,FontStyle.Bold),ForeColor=Color.FromArgb(30,59,99)};
        title.SetBounds(30,y,width-60,23);
        var path=new TextBox{Text=initial,Font=new Font("Microsoft YaHei UI",10),BorderStyle=BorderStyle.FixedSingle};
        path.SetBounds(32,y+27,width-158,30);
        var pick=new Button{Text="浏览…",BackColor=Color.FromArgb(234,242,255),ForeColor=Color.FromArgb(17,77,160),FlatStyle=FlatStyle.Flat};
        pick.FlatAppearance.BorderSize=0;pick.SetBounds(width-115,y+24,84,32);
        pick.Click+=delegate{
            using(var dialog=new FolderBrowserDialog{Description=label+"（请选择专用空文件夹）",SelectedPath=path.Text,ShowNewFolderButton=true})
                if(dialog.ShowDialog(form)==DialogResult.OK)path.Text=dialog.SelectedPath;
        };
        form.Controls.AddRange(new Control[]{title,path,pick});
        path.Tag=pick;return path;
    }
    public static void Enable(TextBox path,bool enabled){path.Enabled=enabled;((Button)path.Tag).Enabled=enabled;}
}
namespace Quill {
    internal static class StoragePaths {
        internal static string Home(string sandbox){
            return sandbox??Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        }
        internal static string Config(string sandbox){return Path.Combine(Home(sandbox),"QuillPlanner","locations-v1.txt");}
        internal static string[] Current(string sandbox){
            string root=Home(sandbox);
            string file=Config(sandbox);
            return Locations.Read(file,Path.Combine(root,"Programs","QuillPlanner"),Path.Combine(root,"QuillPlanner","Planner-v1"));
        }
        internal static string Active(){
            string data=Current(null)[1];
            if(File.Exists(Config(null))&&!Directory.Exists(data))
                throw new IOException("已设定的数据目录不可用。请恢复原目录或连接相应磁盘，未创建空白资料。");
            Locations.Writable(data);
            return data;
        }
        // 主规划页和学校窗口的 WebView2 环境分离。只复制本地规划页的 Local Storage。
        internal static void Transfer(string source,string target){
            Locations.Empty(target);
            Locations.Writable(target);
            if(!Directory.Exists(source))return;
            Locations.Clean(source);
            string local=Path.Combine("EBWebView","Default","Local Storage");
            string from=Path.Combine(source,local);
            if(!Directory.Exists(from)){
                if(Directory.Exists(Path.Combine(source,"EBWebView")))
                    throw new IOException("未识别旧规划存储，请先导出备份并核对原目录。");
                return;
            }
            Locations.Clean(from);
            string store=Path.Combine(from,"leveldb");
            if(!Directory.Exists(store)||!File.Exists(Path.Combine(store,"CURRENT")))
                throw new IOException("无法识别原规划数据库，未切换数据路径。");
            Locations.Clean(store);
            string guard=Path.Combine(store,"LOCK");
            if(File.Exists(guard)){
                try{using(var file=File.Open(guard,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){file.Lock(0,1);file.Unlock(0,1);}}
                catch(IOException){throw new IOException("请退出所有 Quill 窗口，包括便携版，稍等几秒再重试。");}
            }
            Locations.Tree(from,Path.Combine(target,local));
        }
    }
}
