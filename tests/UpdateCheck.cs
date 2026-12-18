using System;
using System.IO;
using System.Text;
using Quill;
class UpdateCheck {
    static void Check(bool condition){ if(!condition)throw new Exception("check failed"); }
    static void Reject(Action fn){ try{fn();}catch(InvalidDataException){return;}throw new Exception("unexpected acceptance"); }
    static byte[] Raw(string s){return Encoding.UTF8.GetBytes(s);}
    static void Main(string[] args){
        string file="Quill-1.10.0-Setup-x64.exe";
        string json="{\"tag_name\":\"v1.10.0\",\"draft\":false,\"prerelease\":false,\"assets\":[{\"state\":\"uploaded\",\"size\":3,\"digest\":\"sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\",\"name\":\""+file+"\",\"browser_download_url\":\"https://github.com/Mknecar/Quill/releases/download/v1.10.0/"+file+"\"}]}";
        Func<string,Updates.Asset> load=s=>Updates.Select(Raw(s),"1.9.0",false);
        var a=load(json);
        Check(a.Version=="1.10.0");
        Check(Updates.Select(Raw(json),"1.10.0",false)==null);
        Check(Updates.Select(Raw(json),"2.0.0",false)==null);
        Reject(()=>load(json.Replace("false","true")));
        Reject(()=>load(json.Replace("v1.10.0","v1.10.0-rc1")));
        Reject(()=>load(json.Replace("github.com","github.com.example.org")));
        Reject(()=>load(json.Replace("sha256:","")));
        Reject(()=>load(json.Replace("\"size\":3","\"size\":90000000")));
        Reject(()=>Updates.Select(Raw(json),"1.0.0",true));
        Check(Updates.Select(Raw(json.Replace("Setup-x64.exe","Portable-x64.zip")),"1.0.0",true)!=null);
        Check(!Updates.TrustedRedirect(new Uri("http://release-assets.githubusercontent.com/file")));
        Check(!Updates.TrustedRedirect(new Uri("https://release-assets.githubusercontent.com.example.net/file")));
        Reject(()=>Updates.Verify(a,Raw("xyz")));
        Reject(()=>Updates.Verify(a,Raw("abcd")));
        Updates.Verify(a,Raw("abc"));
        var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"update-"+Guid.NewGuid().ToString("N"))).FullName;
        a.name="mock.bin";
        Updates.Save(a,Raw("abc"),dir);
        Check(File.ReadAllText(Path.Combine(dir,a.name))=="abc");
        try{Updates.Save(a,Raw("abc"),dir);throw new Exception("overwrite");}catch(IOException){}
        Console.WriteLine("PASS update validation, integrity, new file only: "+dir);
        if(args.Length==1&&args[0]=="--online"){
            byte[] data=Updates.Get("https://api.github.com/repos/Mknecar/Quill/releases/latest",1024*1024,false).GetAwaiter().GetResult();
            foreach(var portable in new[]{false,true}){
                var remote=Updates.Select(data,"0.0.0",portable);
                var bytes=Updates.Get(remote.browser_download_url,(int)remote.size,true).GetAwaiter().GetResult();
                Updates.Verify(remote,bytes);
                Console.WriteLine("PASS "+remote.name+" "+bytes.Length);
            }
        }
    }
}
