'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const R=require('../web/radar'),M=require('../web/model'),T=require('../web/import');
const head=['教学班号','课程名称','教师','上课时间','已选/上限','校区','学号'];
const rows=[head,['X102.01','创作课','甲','星期五 3-4 [1-5]','5/20','东区','never-pass'],
  ['A101.02','图形设计','乙','星期一 1-2 [1-9]','35/35','东区','never-pass'],
  ['B205.08','统计学','丙','待定','1/20','东区','never-pass'],
  ['R104.01','基础课','丁','星期日 7-8 [1-14]','9/15','东区','never-pass']];
const empty=M.empty(),term=empty.profile.term;
const db=T.parse([['课程序号','课程名称','上课时间'],['L201.03','必修课','星期五 3-4 [1-7]']],empty,'current',term).next;
function scan(input=rows,map=T.detect(input)){return R.scan(input,map,db,term)}
test('跟随只交原表行号和时间复核标记，优先级不按表格顺序重排',()=>{
 const q=scan(),plan=R.followRows(q,[q.items[3],q.items[1],q.items[2]]);
 a.deepEqual(plan,[{row:4,clear:true},{row:2,clear:true},{row:3,clear:false}]);
 a.ok(!JSON.stringify(plan).includes('never-pass'));
 a.throws(()=>R.followRows(q,[q.items[0]]));
 a.throws(()=>R.followRows(q,[q.items[1],q.items[1]]));
 a.throws(()=>R.followRows(q,[]));
 a.throws(()=>R.followRows(q,[{...q.items[1],time:'假时段'}]));
});
test('错学期的行跳过后仍按原位置引用，重复班号不允许跟随',()=>{
 const data=[head.concat('学期'),rows[1].concat(String(term===1?2:1)),rows[2].concat(String(term))];
 const q=scan(data);
 a.deepEqual(R.followRows(q,[q.items[0]]),[{row:2,clear:true}]);
 const same=scan(rows.concat([rows[2]]));
 a.throws(()=>R.followRows(same,[same.items[1]]));
});
test('改过列映射、列名不明确和本地表格不创建有效的跟随行',()=>{
 const mapping=T.detect(rows);mapping.custom=true;
 const q=scan(rows,mapping);
 a.throws(()=>R.followRows(q,[q.items[1]]));
 a.throws(()=>R.followRows({items:q.items},[q.items[2]]));
});
