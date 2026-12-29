using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
namespace Quill {
    internal static class WatchCheck {
        static int passed;
        internal static void Must(bool ok,string label){
            if(!ok)throw new Exception(label);
            Console.WriteLine("PASS "+label);passed++;
        }
        static void Refuse(Action act,string label){
            try{act();}catch(InvalidDataException){Must(true,label);return;}
            throw new Exception(label);
        }
        internal static string Sheet(){
            return new JavaScriptSerializer().Serialize(new[]{new[]{
                new[]{"课程序号","课程名称","教师","上课时间","校区","已选/上限/剩余","备注"},
                new[]{"D102.01","设计基础","林老师","星期二1-2 [1-12]","东","12/12/0","discard"},
                new[]{"D102.02","设计基础","王老师","星期四1-2 [1-12]","东","9/12/3","discard"},
                new[]{"D109.02","编曲","林老师","","西","6/8/2","discard"}
            }});
        }
        internal static string Message(string id,string choices){
            return "{\"id\":\""+id+"\",\"sheet\":0,\"choices\":["+choices+"]}";
        }
        const string First="{\"row\":1,\"clear\":true}",Second="{\"row\":2,\"clear\":true}",Third="{\"row\":3,\"clear\":false}";
        static void Unit(){
            var b=WatchBatch.From(Sheet(),23);
            string msg=Message(b.Id,Second+","+First+","+Third);
            WatchList plan=b.Select(msg,23);
            Must(plan.Targets.Length==3&&plan.Targets[0].section=="D102.02"&&plan.Targets[1].section=="D102.01","按关注优先级提取真实表格行");
            Must(!new JavaScriptSerializer().Serialize(plan.Targets).Contains("discard"),"目标不含备注或非课程字段");
            Refuse(()=>b.Select(msg,24),"页面变更后旧批次失效");
            Refuse(()=>b.Select(Message(new string('a',32),First),23),"其它窗口的行号不可复用");
            Refuse(()=>b.Select(Message(b.Id,First+","+First),23),"重复行拒绝");
            Refuse(()=>b.Select(Message(b.Id,"{\"row\":0,\"clear\":true}"),23),"表头不可用");
            Refuse(()=>b.Select(Message(b.Id,"{\"row\":41,\"clear\":true}"),23),"越界行拒绝");
            Refuse(()=>b.Select(Message(b.Id,String.Join(",",Enumerable.Repeat(First,21))),23),"最多 20 个班");
            Refuse(()=>b.Select(Message(b.Id,"{\"row\":3,\"clear\":true}"),23),"无时段不能冒充已核对");
            var dup=WatchBatch.From(Sheet().Replace("D102.02","D102.01"),23);
            Refuse(()=>dup.Select(Message(dup.Id,First),23),"同号多行不能跟随");
            var x=WatchBatch.From(Sheet().Replace("课程序号","名单"),23);
            Refuse(()=>x.Select(Message(x.Id,First),23),"非班号表不能跟随");
            var open=new WatchReading{index=1,left=2,canEnroll=true};
            var other=new WatchReading{index=2,left=3,canEnroll=true};
            var first=new WatchReading{index=0,left=0,canEnroll=true};
            var rows=new[]{other,open,first};
            Must(plan.Best(rows)==1,"跳过满班与时间待核的班");
            first.left=1;Must(plan.Best(rows)==0,"低余量首选优先于高余量备选");
            first.canEnroll=false;Must(plan.Best(rows)==1,"禁用班不进入定位");
            Must(plan.Best(new[]{other})==-1,"时间待核不自动定位");
            Refuse(()=>plan.Best(new[]{open,open}),"重复下标不接受");
            Refuse(()=>plan.Best(new[]{new WatchReading{index=8,left=1,canEnroll=true}}),"越界结果不接受");
            Refuse(()=>plan.Best(new[]{new WatchReading{index=0,canEnroll=true}}),"余量缺失不当零");
            Must(WatchPolicy.QuerySupported("https://eams.uestc.edu.cn/eams/stdElectCourse!defaultPage.action"),"支持的选课页校验");
            foreach(var addr in new[]{"https://eams.uestc.edu.cn.example.org/eams/stdElectCourse.action","https://eams.uestc.edu.cn/eams/publicSearch.action","https://campus.example.edu/courses","https://eams.uestc.edu.cn/eams/stdElectCourse!drop.action","https://eams.uestc.edu.cn:444/eams/stdElectCourse.action"})
                Must(!WatchPolicy.QuerySupported(addr),"未知或非选课入口不触发查询");
            var server=new DateTimeOffset(2030,2,1,12,0,0,TimeSpan.Zero);
            Must(WatchPolicy.RetrySeconds("7",null,server)==7,"短等待时间按秒处理");
            Must(WatchPolicy.RetrySeconds("0",null,server)==0&&WatchPolicy.RetrySeconds("unknown",null,server)==-1,
                "零秒与未指定等待时间分开处理");
            Must(WatchPolicy.RetrySeconds("999999999999999999999",null,server)==Int32.MaxValue,"超大时长不回绕");
            var resume=server.AddSeconds(93).ToString("r");
            Must(WatchPolicy.RetrySeconds(resume,server.ToString("r"),server.AddHours(2))==93&&
                 WatchPolicy.RetrySeconds(resume,server.ToString("r"),server.AddHours(-2))==93,"服务器时钟优先");
            Must(WatchPolicy.ListRead("https://eams.uestc.edu.cn/eams/stdElectCourse!data.action?filter=x","GET"),"支持校方列表 GET");
            foreach(string path in new[]{"!drop","!enroll","!submit","!delete","!queryOther","!defaultPage"})
                Must(!WatchPolicy.ListRead("https://eams.uestc.edu.cn/eams/stdElectCourse"+path+".action","GET"),"非名单查询不自动恢复");
            Must(!WatchPolicy.ListRead("https://eams.uestc.edu.cn/eams/stdElectCourse!query.action","POST")&&
                !WatchPolicy.ListRead("https://eams.uestc.edu.cn.example.org/eams/stdElectCourse!data.action","GET"),"未知来源或写请求不能重试");
            var bell=new WatchBell();
            Must(bell.OnReading(1,new[]{open},0)&&!bell.OnReading(1,new[]{open},40000),"同班持续有余量只提示一次");
            bell.OnReading(-1,new WatchReading[0],42000);
            Must(!bell.OnReading(1,new[]{open},44000),"班次短暂不显示不算重新放位");
            open.left=0;bell.OnReading(-1,new[]{open},45000);open.left=1;
            Must(bell.OnReading(1,new[]{open},46000),"确认满员后再放位可以提示");
            open.left=0;bell.OnReading(-1,new[]{open},47000);open.left=1;
            Must(!bell.OnReading(1,new[]{open},48000)&&!bell.OnReading(1,new[]{open},90000),"连续抖动不会补发提示音");
            Must(WatchPolicy.Due(5100,100,5)&&!WatchPolicy.Due(5099,100,5)&&!WatchPolicy.Due(10,0,0)&&!WatchPolicy.Due(10000,9999,1),"按单调时钟限速，非法档位不触发");
        }
        [STAThread]static int Main(){
            try{Unit();Console.WriteLine(passed+" checks passed");return 0;}
            catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
        }
    }
}
