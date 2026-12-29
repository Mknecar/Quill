using System;
using System.IO;
using System.Globalization;
using System.Linq;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Quill {
    // 本机规划页只提交已获准的表格行号，不接受地址、脚本、自由文本或任意查询参数。
    internal sealed class WatchTarget {
        public string section,name,teacher,time,campus,year,term,code;
    }
    internal sealed class WatchReading {
        public int? index {get;set;}
        public int? left {get;set;}
        public bool? canEnroll {get;set;}
    }
    internal sealed class WatchReply {
        public string state {get;set;}
        public bool markLost {get;set;}
        public int? seconds {get;set;}
        public WatchReading[] items {get;set;}
    }
    internal sealed class WatchList {
        internal readonly WatchTarget[] Targets;
        internal readonly bool[] Clear;
        internal readonly int Sheet;
        internal WatchList(WatchTarget[] targets,bool[] clear,int sheet){Targets=targets;Clear=clear;Sheet=sheet;}
        internal int Best(WatchReading[] rows){
            if(rows==null||rows.Length>Targets.Length)throw new InvalidDataException();
            var seen=new HashSet<int>();
            int best=-1;
            foreach(var item in rows){
                if(item==null||!item.index.HasValue||!item.left.HasValue||!item.canEnroll.HasValue||
                   item.index<0||item.index>=Targets.Length||item.left< -999999||item.left>999999||
                   !seen.Add(item.index.Value))throw new InvalidDataException();
                int i=item.index.Value;
                if(item.left>0&&item.canEnroll==true&&Clear[i]&&(best<0||i<best))best=i;
            }
            return best;
        }
    }
    // 重绘、未出现在当前页和备选切换都不算重新放位。只有确认满班才重新允许同班提醒。
    internal sealed class WatchBell {
        readonly HashSet<int> announced=new HashSet<int>();
        long last=-30000;
        internal bool OnReading(int best,WatchReading[] rows,long now){
            foreach(var item in rows)if(item.left<=0)announced.Remove(item.index.Value);
            if(best<0||!announced.Add(best)||now-last<30000)return false;
            last=now;
            return true;
        }
    }
    internal static class WatchPolicy {
        internal static bool ListRead(string address,string method){
            Uri u;
            return method=="GET"&&Uri.TryCreate(address,UriKind.Absolute,out u)&&u.Scheme=="https"&&
                u.IsDefaultPort&&u.UserInfo==""&&u.Host=="eams.uestc.edu.cn"&&
                Regex.IsMatch(u.AbsolutePath,@"\A/eams/(?:stdElectCourse|stdElect|electCourse)!(?:query|search|data|electableLessonList)\.action\z");
        }
        static bool HttpDate(string text,out DateTimeOffset value){
            return DateTimeOffset.TryParseExact(text,new[]{"r","dddd, dd-MMM-yy HH':'mm':'ss 'GMT'","ddd MMM d HH':'mm':'ss yyyy"},
                CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal|DateTimeStyles.AllowWhiteSpaces,out value);
        }
        internal static int RetrySeconds(string raw,string serverDate,DateTimeOffset now){
            if(String.IsNullOrWhiteSpace(raw))return -1;
            raw=raw.Trim();
            int seconds;
            if(Regex.IsMatch(raw,@"\A[0-9]+\z"))
                return Int32.TryParse(raw,NumberStyles.None,CultureInfo.InvariantCulture,out seconds)?seconds:Int32.MaxValue;
            DateTimeOffset next,origin;
            if(!HttpDate(raw,out next))return -1;
            if(!HttpDate(serverDate,out origin))origin=now;
            return (int)Math.Min(Int32.MaxValue,Math.Max(0,Math.Ceiling((next-origin).TotalSeconds)));
        }
        internal static bool QuerySupported(string address){
            Uri u;
            return Uri.TryCreate(address,UriKind.Absolute,out u)&&u.Scheme=="https"&&u.IsDefaultPort&&
                u.UserInfo==""&&u.Host=="eams.uestc.edu.cn"&&
                Regex.IsMatch(u.AbsolutePath,@"\A/eams/(?:stdElectCourse|stdElect|electCourse)(?:!(?:defaultPage|index))?\.action\z");
        }
        internal static bool StaticAsset(string destination,string address){
            if(destination=="image"||destination=="font"||destination=="style")return true;
            Uri u;
            return String.IsNullOrEmpty(destination)&&Uri.TryCreate(address,UriKind.Absolute,out u)&&
                Regex.IsMatch(u.AbsolutePath,@"\.(?:ico|png|jpe?g|svg|gif|css|webp|woff2?|ttf)$",RegexOptions.IgnoreCase);
        }
        internal static bool Due(long now,long last,int seconds){
            return (seconds==5||seconds==15||seconds==30)&&now>=last&&now-last>=seconds*1000L;
        }
    }
    internal sealed class WatchBatch {
        internal readonly string Id;
        internal readonly int Revision;
        readonly WatchTarget[][] sheets;
        WatchBatch(int revision,int count,string id){Revision=revision;sheets=new WatchTarget[count][];Id=id;}
        static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=6000000,RecursionLimit=12};
        static readonly Dictionary<string,string> fields=Json.Deserialize<Dictionary<string,string>>(Ui.Resource("headers.json"));
        static readonly string[] allowed={"section","name","teacher","campus","year","term","code","time","load","registered","capacity","left"};
        static string Field(string label){
            string key=Regex.Replace((label??"").Normalize(NormalizationForm.FormKC).ToLowerInvariant(),
                @"[\s*_：:]|\((学分|分|人|必填|可选|中文|门|points?|units?)\)","");
            string role;
            return fields.TryGetValue(key,out role)&&allowed.Contains(role)?role:null;
        }
        // 只在当前窗口内保留已识别余量表的课程列。导航、撤销、下一次读取时失效。
        internal static WatchBatch From(string json,int revision,string id=null){
            var data=Json.Deserialize<string[][][]>(json);
            if(data==null||data.Length>12)throw new InvalidDataException();
            var capture=new WatchBatch(revision,data.Length,id??Guid.NewGuid().ToString("N"));
            for(int s=0;s<data.Length;s++){
                var table=data[s];
                if(table==null||table.Length<2||table.Length>3001||table[0]==null||table[0].Length>160)continue;
                var cols=table[0].Select(Field).ToArray();
                if(!cols.Contains("section")||!cols.Contains("name")||
                   !(cols.Contains("load")||cols.Contains("left")||cols.Contains("registered")&&cols.Contains("capacity"))||
                   cols.Where(k=>k!=null).GroupBy(k=>k).Any(g=>g.Count()>1))continue;
                var rows=new WatchTarget[table.Length];
                var seen=new Dictionary<string,int>(StringComparer.Ordinal);
                for(int r=1;r<table.Length;r++){
                    var line=table[r];
                    if(line==null||line.Length!=cols.Length)continue;
                    Func<string,string> get=k=>{
                        int pos=Array.IndexOf(cols,k);
                        return pos<0?"":(line[pos]??"").Trim();
                    };
                    string section=get("section").Normalize(NormalizationForm.FormKC).ToUpperInvariant();
                    if(section.Length<1||section.Length>64||section.IndexOfAny(new[]{'\n','\r'})>=0)continue;
                    if(seen.ContainsKey(section)){rows[seen[section]]=null;continue;}
                    seen[section]=r;
                    if(get("name")==""||get("name").Length>120||get("teacher").Length>100||
                       get("time").Length>550||get("campus").Length>64||get("year").Length>64||
                       get("term").Length>64||get("code").Length>64||
                       get("load")==""&&get("left")==""&&(get("registered")==""||get("capacity")==""))continue;
                    rows[r]=new WatchTarget{section=section,name=get("name"),teacher=get("teacher"),campus=get("campus"),
                         time=get("time"),code=get("code"),term=get("term"),year=get("year")};
                }
                capture.sheets[s]=rows;
            }
            return capture;
        }
        static int Index(Dictionary<string,object> obj,string key){
            object value;
            if(obj==null||!obj.TryGetValue(key,out value)||!(value is int))throw new InvalidDataException();
            return (int)value;
        }
        internal WatchList Select(string text,int revision){
            if(Revision!=revision||String.IsNullOrEmpty(text)||text.Length>2048)throw new InvalidDataException();
            var d=Json.DeserializeObject(text) as Dictionary<string,object>;
            object id,choices;
            if(d==null||d.Count!=3||!d.TryGetValue("id",out id)||Id!=id as string||
               !d.TryGetValue("choices",out choices))throw new InvalidDataException();
            int sheet=Index(d,"sheet");
            var list=choices as object[];
            if(sheet<0||sheet>=sheets.Length||sheets[sheet]==null||list==null||list.Length==0||list.Length>20)
                throw new InvalidDataException();
            var targets=new WatchTarget[list.Length];
            var clear=new bool[list.Length];
            var seen=new HashSet<int>();
            for(int i=0;i<list.Length;i++){
                var choice=list[i] as Dictionary<string,object>;
                int at=Index(choice,"row");
                object safe;
                if(!seen.Add(at)||at<1||at>=sheets[sheet].Length||choice.Count!=2||
                    !choice.TryGetValue("clear",out safe)||!(safe is bool))throw new InvalidDataException();
                var target=sheets[sheet][at];
                if(target==null||((bool)safe&&target.time.Length==0))throw new InvalidDataException();
                clear[i]=(bool)safe;
                targets[i]=target;
            }
            return new WatchList(targets,clear,sheet);
        }
    }
}
