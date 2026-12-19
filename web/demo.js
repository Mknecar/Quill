/* 仅用于主动进入的临时示例。代码、名称、教师、时间和分数全部虚构。 */
function example() {
  const M = Model,
    d = M.empty();
  d.profile = M.profile({
    major: '虚构示例 · 设计与计算',
    year: d.profile.year - 1,
    term: 3,
    count: 8,
    goal: 144,
    limit: 22,
    groups: [
      { name: '专业基础', goal: 54 },
      { name: '专业方向', goal: 6 },
      { name: '人文与艺术', goal: 4 },
      { name: '实践', goal: 20 },
    ],
  });
  const add = (
    n,
    name,
    credit,
    group,
    terms,
    type = '必修',
    status = 'open',
    taken = null,
    score = '',
    gp = null
  ) => {
    const c = M.course({ code: 'DEMO' + n, name, credit, group, terms, type, status, taken, score, gp }, 8);
    d.courses.push(c);
    return c;
  };
  const cls = (c, index, teacher, time, place, pool, min, pick = false, pref = 'normal') => {
    const s = M.section(
      {
        section: c.code + '.0' + index,
        term: 3,
        teacher,
        place,
        time,
        pool,
        pref,
        exam: '考查',
        capacity: 60,
      },
      8
    );
    M.addSection(c, s, pick);
    if (min !== null)
      for (const i of [0, 1])
        d.history.push(
          M.historical({
            code: c.code,
            teacher,
            section: s.section,
            year: (d.profile.year - 2 + i) + '-' + (d.profile.year - 1 + i) + '-1',
            min: min + 2 * i,
            count: 60,
          })
        );
  };
  const basic = '专业基础',
    major = '专业方向',
    art = '人文与艺术',
    practice = '实践';
  add(11, '图形表达基础', 4, basic, [1], '必修', 'done', 1, '86', 3.6);
  add(12, '设计史选读', 2, art, [1, 2, 3, 4], '选修', 'done', 1, '优秀', 4);
  add(13, '空间与结构', 3, basic, [2], '必修', 'done', 2, '83', 3.3);
  add(14, '创意编程', 4, basic, [2], '必修', 'done', 2, '91', 4);
  let c = add(21, '数据可视化', 3, basic, [3]);
  cls(c, 1, '甲老师', '周一 1-3节 1-16周', '示例楼 205', 'A', 41, true, 'keep');
  cls(c, 2, '乙老师', '周四 1-3节 1-16周', '示例楼 202', 'A', 30);
  c = add(22, '交互设计原理', 3, basic, [3, 5]);
  cls(c, 1, '丙老师', '周二 3-5节 1-16周', '示例楼 304', 'A', 30, true, 'red');
  cls(c, 2, '丁老师', '周四 7-9节 1-16周', '示例楼 106', 'A', 18);
  c = add(23, '数字媒介实验', 2, practice, [3], '必修', 'assigned', 3);
  cls(c, 1, '戊老师', '周五 5-8节 1-8周', '实验室 03', '', null);
  c.pick = M.sk(c.sections[0]);
  c = add(24, '信息叙事', 3, major, [3, 5], '限选');
  cls(c, 1, '己老师', '周三 1-3节 1-16周', '示例楼 110', 'A', 36, true);
  cls(c, 2, '庚老师', '周三 5-7节 1-16周', '示例楼 205', 'A', 10);
  c = add(25, '声音与空间', 2, art, [2, 3, 4, 5, 6], '选修');
  cls(c, 1, '辛老师', '周四 3-4节 1-16周', '实验室 01', 'B', 23, true);
  c = add(26, '色彩与感知', 2, art, [3, 4, 5, 6], '选修');
  cls(c, 1, '壬老师', '周一 2-3节 1-16周', '示例楼 305', 'B', null);
  c = add(27, '创意程序设计', 3, major, [3, 4], '选修');
  cls(c, 1, '癸老师', '周三 7-9节 1-16周', '实验室 02', 'C', null);
  add(28, '形态研究', 2, major, [3, 5, 7], '选修');
  add(29, '项目工作坊', 3, practice, [4, 6]);
  add(30, '毕业创作', 8, practice, [8]);
  return M.check(d);
}
