'use strict';
const {test} = require('node:test');
const a = require('node:assert/strict');
const M = require('../web/model'), T = require('../web/import');
const head = ['课程序号','课程名称','教师','课程安排','已选/上限/剩余','校区','学号'];
const rows = [head,
  ['Z101.01','星图','甲','（单）第1-13周 星期三7-8节 教室A','18/20/2','东','ignored'],
  ['Z101.02','星图','乙','第1-8周 星期三8-9节 教室B','10/20/10','西','ignored'],
  ['Z101.021','星图','丙','待定','19/20/1','东','ignored'],
  ['Z102.01','山川','甲','星期一 3-4 [1-5,7-16]','21/20/-1','西','ignored']];
function database(){
  const db=M.empty();
  const result=T.parse([['课程序号','课程名称','上课时间'],['Y123.07','光学','星期三 7-8 [2-12双]']],db,'current',db.profile.term);
  a.deepEqual(result.errors,[]);
  return result.next;
}
test('雷达只核本学期正式课表，分开报告余量、撞课和待核；不保存原表',()=>{
  const db=database(),before=JSON.stringify(db), columns=T.detect(rows);
  a.equal(columns.cols[4],'load');
  a.equal(columns.cols[3],'time');
  const radar=require('../web/radar');
  const snap=radar.scan(rows,columns,db,db.profile.term);
  a.equal(snap.confirmed,1);
  a.deepEqual(snap.items.map(x=>[x.section,x.left,x.state]),[
    ['Z101.01',2,'clear'],['Z101.02',10,'busy'],['Z101.021',1,'check'],['Z102.01',-1,'clear']]);
  a.match(snap.items[1].detail,/光学.*周三.*8.*2/);
  a.equal(JSON.stringify(snap).includes('ignored'),false);
  a.equal(before,JSON.stringify(db));
});

const Radar = require('../web/radar');
test('合并人数正确也不能掩盖其他列中的非整数或进制写法',()=>{
  const db=database();
  const data=[['课程序号','课程名称','已选/上限/剩余','已选人数','容量','剩余人数'],
    ['W01.01','样例','1/12/11','1e0','12','11'],
    ['W01.02','样例','1/12/11','1','0xc','11'],
    ['W01.03','样例','1/12/11','1','12','11.0'],
    ['W01.04','样例','1/12/11','1','12','+11']];
  const snapshot=Radar.scan(data,T.detect(data),db,1);
  a.deepEqual(snapshot.items.map(x=>x.section),['W01.04']);
  a.equal(snapshot.issues.length,3);
});
test('混合语言的第二段时间不能被忽略，未识别的时段留待核对',()=>{
  const db=database();
  const data=[head,
    ['C01.01','虚构课一','甲','周一 1-2 [1-8]；Wed 7-8 [1-8]','2/10/8','南'],
    ['C02.01','虚构课二','乙','周一 1-2 [1-8]；Thu 9:30-11:00','2/10/8','南'],
    ['C03.01','虚构课三','丙','Monday 1-2 [1-8];Wednesday 7-8 [1-8]','2/10/8','南'],
    ['C04.01','虚构课四','丁','周一 1-2 [1-8]；TBA','2/10/8','南']];
  const snap=Radar.scan(data,T.detect(data),db,db.profile.term);
  a.deepEqual(snap.items.map(x=>x.state),['busy','check','busy','check']);
  a.throws(()=>Radar.followRows(snap,[snap.items[0]]));
  a.equal(Radar.followRows(snap,[snap.items[1]])[0].clear,false);
});
test('雷达按班号或课号精确筛选，空位优先但不把冲突推在可用项之前',()=>{
  const db=database(),snap=Radar.scan(rows,T.detect(rows),db,db.profile.term);
  const list=(targets,query='')=>Radar.filter(snap,targets,query).map(x=>x.section);
  a.deepEqual(list('Z101.02'),['Z101.02']);
  a.deepEqual(list('Z101.02 Z101.01'),['Z101.01','Z101.02']);
  a.deepEqual(list('z101','星图 -西'),['Z101.01','Z101.021']);
  a.deepEqual(list('','-甲'),['Z101.021','Z101.02']);
  a.deepEqual(list('Z101.0'),[]);
});
test('余量不等于历史中选数，重复冲突、矛盾和其他学期都不作有余量提示',()=>{
  const db=database();
  const matrix=[['学期','课程序号','课程名称','已选人数','容量','剩余人数','上课时间'],
    ['1','P01.01','测试',9,12,3,'第2周 周三 7-8节'],
    ['1','P01.01','测试',8,12,4,'第2周 周三 7-8节'],
    ['2','P01.02','测试',7,12,5,'第2周 周三 7-8节'],
    ['1','P01.03','测试',7,12,6,'第2周 周三 7-8节'],
    ['1','Y123.05','光学',7,12,5,'第2周 周二 7-8节']];
  const snap=Radar.scan(matrix,T.detect(matrix),db,1);
  a.equal(snap.items.length,1);
  a.equal(snap.items[0].state,'held');
  a.equal(snap.issues.length,2);a.equal(snap.outside,1);
  const old=[['课程序号','课程名称','中选人数','容量'],['P01.01','测试',1,20]];
  a.throws(()=>Radar.scan(old,T.detect(old),db,1),/剩余/);
  const map=T.detect(rows);map.cols[6]='code';
  a.throws(()=>Radar.scan(rows,map,db,1),/表头/);
});
test('英文独立余量、无课表、仅有拟选班和已选课缺时段均不误报',()=>{
  const data=[['Course Code','Section ID','Available Seats','Schedule'],['CHEM','A',8,'第1-8周 周一 3-4节']];
  const db=database();
  const check=()=>Radar.scan(data,T.detect(data),db,1).items[0];
  a.equal(check().state,'clear');
  db.courses[0].sections[0].time='';
  a.equal(check().state,'check');
  db.courses[0].status='open';
  a.equal(check().state,'check');
  a.equal(check().left,8);
  a.equal(Radar.scan(data,T.detect(data),M.empty(),1).confirmed,0);
});
