using System;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

namespace Quill {
    // 只接受固定仓库的正式版。页面不提供下载地址、文件名、校验值或本机路径。
    internal sealed class Updates {
        const string Api="https://api.github.com/repos/Mknecar/Quill/releases/latest";
        const string Repo="https://github.com/Mknecar/Quill/releases/download/";
        const int Limit=32*1024*1024;
        [DataContract] internal sealed class Release {
            [DataMember(IsRequired=true)] public string tag_name {get;set;}
            [DataMember(IsRequired=true)] public bool draft {get;set;}
            [DataMember(IsRequired=true)] public bool prerelease {get;set;}
            [DataMember(IsRequired=true)] public Asset[] assets {get;set;}
        }
        [DataContract] internal sealed class Asset {
            [DataMember] public string name {get;set;}
            [DataMember] public string browser_download_url {get;set;}
            [DataMember] public string digest {get;set;}
            [DataMember] public string state {get;set;}
            [DataMember] public long size {get;set;}
            public string Version;
        }
        internal static Asset Select(byte[] data, string current, bool portable) {
            Release release;
            using(var ms=new MemoryStream(data))
                release=(Release)new DataContractJsonSerializer(typeof(Release)).ReadObject(ms);
            if(release==null||release.draft||release.prerelease||
               !Regex.IsMatch(release.tag_name??"",@"\Av(0|[1-9][0-9]{0,6})\.(0|[1-9][0-9]{0,6})\.(0|[1-9][0-9]{0,6})\z"))
                throw new InvalidDataException();
            string version=release.tag_name.Substring(1);
            if(new Version(version)<=new Version(current))return null;
            string name="Quill-"+version+(portable?"-Portable-x64.zip":"-Setup-x64.exe");
            Asset found=null;
            foreach(var a in release.assets??new Asset[0]){
                if(a==null||a.name!=name)continue;
                if(found!=null||a.state!="uploaded"||a.size<=0||a.size>Limit||
                   a.browser_download_url!=Repo+release.tag_name+"/"+name||
                   !Regex.IsMatch(a.digest??"",@"\Asha256:[0-9a-f]{64}\z"))throw new InvalidDataException();
                a.Version=version;found=a;
            }
            if(found==null)throw new InvalidDataException();
            return found;
        }
        internal static bool TrustedRedirect(Uri u) {
            return u!=null&&u.IsAbsoluteUri&&u.Scheme=="https"&&u.Port==443&&u.UserInfo==""&&
                u.Host=="release-assets.githubusercontent.com";
        }
        internal static async Task<byte[]> Get(string url,int bound,bool package){
            using(var client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false})){
                client.Timeout=TimeSpan.FromSeconds(package?60:12);
                client.MaxResponseContentBufferSize=bound;
                client.DefaultRequestHeaders.UserAgent.ParseAdd("Quill-Desktop");
                var uri=new Uri(url);
                if(package?(!url.StartsWith(Repo,StringComparison.Ordinal)):url!=Api)throw new InvalidDataException();
                using(var response=await client.GetAsync(uri).ConfigureAwait(false)){
                    if(response.StatusCode==System.Net.HttpStatusCode.OK)return await response.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                    if(!package||(int)response.StatusCode!=302||!TrustedRedirect(response.Headers.Location))
                        throw new InvalidDataException();
                    using(var cdn=await client.GetAsync(response.Headers.Location).ConfigureAwait(false)){
                        if(cdn.StatusCode!=System.Net.HttpStatusCode.OK)throw new InvalidDataException();
                        return await cdn.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                    }
                }
            }
        }
        internal static void Verify(Asset asset,byte[] bytes){
            using(var sha=SHA256.Create()){
                var actual="sha256:"+BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
                if(bytes.LongLength!=asset.size||asset.digest!=actual)throw new InvalidDataException();
            }
        }
        // 保留 Windows 的互联网来源标记。不支持标记的文件系统不落地安装包。
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
        static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint mode,uint attrs,IntPtr template);
        internal static void Save(Asset asset,byte[] bytes,string folder){
            Verify(asset,bytes);
            string path=Path.Combine(folder,asset.name);
            if(File.Exists(path))throw new IOException("exists");
            string tmp=Path.Combine(folder,"Quill-"+Guid.NewGuid().ToString("N")+".partial");
            bool created=false;
            try {
                using(var file=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    created=true;file.Write(bytes,0,bytes.Length);
                }
                using(var handle=CreateFile(tmp+":Zone.Identifier",0x40000000,0,IntPtr.Zero,2,128,IntPtr.Zero)){
                    if(handle.IsInvalid)throw new IOException();
                    using(var stream=new FileStream(handle,FileAccess.Write)){
                        var mark=Encoding.ASCII.GetBytes("[ZoneTransfer]\r\nZoneId=3\r\nHostUrl="+asset.browser_download_url+"\r\n");
                        stream.Write(mark,0,mark.Length);
                    }
                }
                File.Move(tmp,path);
                created=false;
            } finally {if(created)try{File.Delete(tmp);}catch(IOException){}}
        }

        readonly Form owner;
        readonly Action<string> send;
        readonly bool portable;
        Asset available;
        bool busy;
        internal Updates(Form form,Action<string> output){
            owner=form;send=output;portable=!File.Exists(Path.Combine(Ui.Base,"QuillSetup.exe"));
        }
        internal void Status(string state){
            if(!owner.IsDisposed)send("{\"type\":\"quill-update\",\"status\":\""+state+"\",\"version\":\""+
                (available==null?"":available.Version)+"\",\"package\":\""+(portable?"ZIP":"EXE")+"\"}");
        }
        internal async void Check(){
            if(busy)return;
            busy=true;
            try{
                Status("checking");
                var bytes=await Get(Api,1024*1024,false);
                available=Select(bytes,Ui.Version,portable);
                Status(available==null?"current":"available");
            }catch{Status("error");}finally{busy=false;}
        }
        internal async void Download(){
            if(busy||available==null||owner.IsDisposed)return;
            busy=true;
            try{
                var asset=available;
                using(var dialog=new FolderBrowserDialog{Description="选择保存 "+asset.name+" 的文件夹。下载后将检查 SHA-256，不自动安装。"}){
                    if(dialog.ShowDialog(owner)!=DialogResult.OK)return;
                    string folder=dialog.SelectedPath;
                    if(File.Exists(Path.Combine(folder,asset.name))){
                        MessageBox.Show(owner,"同名文件已存在。请另选文件夹，不会覆盖原文件。",Ui.Name);
                        return;
                    }
                    Status("downloading");
                    var bytes=await Get(asset.browser_download_url,(int)asset.size,true);
                    if(owner.IsDisposed)return;
                    await Task.Run(()=>Save(asset,bytes,folder));
                    if(owner.IsDisposed)return;
                    Status("saved");
                    MessageBox.Show(owner,"下载和校验完成。\n"+Path.Combine(folder,asset.name)+
                        (portable?"\n请先备份，退出旧版后解压到新文件夹。":"\n请先备份，退出 Quill 后运行安装包。安装包未签名，请保留系统保护。"),Ui.Name);
                }
            }catch{Status("failed");}finally{busy=false;}
        }
    }
}
