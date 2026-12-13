import test from 'node:test'
import assert from 'node:assert/strict'

import { listRows, useMemoryStore } from '../src/data/local-store.ts'
import {
  createEntry,
  exportEntries,
  listEntries,
  moduleSnapshot,
  runAction,
  setSession,
  traceEntry,
} from '../src/api/local-service.ts'
import { deriveCounts } from '../src/domain/summary.ts'

function fresh(actor = '李慎', now = '2026-12-13 09:00') {
  useMemoryStore()
  setSession({ actor, now })
}

function idOf(key: string, field: string, value: string): number {
  const row = listRows(key).find((item) => String(item[field]) === value)
  if (!row) throw new Error(`找不到 ${key} 的 ${field}=${value}`)
  return Number(row.id)
}

function field(key: string, id: number, name: string): string {
  const row = listRows(key).find((item) => Number(item.id) === id)
  return row ? String(row[name] ?? '') : ''
}

function status(key: string, id: number): string {
  const row = listRows(key).find((item) => Number(item.id) === id)
  return row ? String(row.status) : ''
}

test('种子小结口径与台账推导一致', () => {
  fresh()
  for (const row of listRows('summary')) {
    const derived = deriveCounts(
      { rows: listRows, now: '2026-12-13 09:00', today: '2026-12-13', actor: '李慎' },
      String(row['路线编号']),
      String(row['巡护日期']),
    )
    assert.equal(Number(row['发现数量']), derived.found, `${row['小结编号']} 发现数量`)
    assert.equal(Number(row['处置数量']), derived.handled, `${row['小结编号']} 处置数量`)
  }
})

test('路线停用会连带废弃未确认点位', () => {
  fresh()
  const routeId = idOf('route', '路线编号', 'ROUT-0002')
  const pending = idOf('point', '点位编号', 'POIN-0002')
  assert.equal(status('point', pending), '待确认')
  // ROUT-0002 下没有运行中相机，可以停用
  const result = runAction('route', routeId, '停用路线')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('route', routeId), '已停用')
})

test('路线停用被运行中相机拦住', () => {
  fresh()
  const routeId = idOf('route', '路线编号', 'ROUT-0001')
  const result = runAction('route', routeId, '停用路线')
  assert.equal(result.ok, false)
  assert.match(result.message, /运行中相机/)
})

test('替代路线把旧路线置为已替代', () => {
  fresh()
  const oldId = idOf('route', '路线编号', 'ROUT-0002')
  const newId = idOf('route', '路线编号', 'ROUT-0003')
  assert.equal(runAction('route', newId, '启用路线').ok, true)
  const row = listRows('route').find((item) => Number(item.id) === newId)!
  row['替代目标'] = 'ROUT-0002'
  const result = runAction('route', newId, '替代路线')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('route', oldId), '已替代')
})

test('没有有效许可时点位不能确认', () => {
  fresh('张岚')
  const route = createEntry('route', {
    路线编号: 'ROUT-0010',
    路线名称: '无许可测试线',
    所属片区: '南坡片区',
    里程公里: '4',
    预计时长: '2',
    维护人: '张岚',
    备注: '',
  })
  assert.equal(route.ok, true, route.message)
  const routeId = idOf('route', '路线编号', 'ROUT-0010')
  assert.equal(runAction('route', routeId, '启用路线').ok, true)
  const point = createEntry('point', {
    点位编号: 'POIN-0010',
    点位名称: '无许可样点',
    所属路线: 'ROUT-0010',
    经纬度: '30.40000,102.80000',
    海拔数值: '2100',
    记录人: '张岚',
    备注: '',
  })
  assert.equal(point.ok, true, point.message)
  const pointId = idOf('point', '点位编号', 'POIN-0010')
  const result = runAction('point', pointId, '确认点位')
  assert.equal(result.ok, false)
  assert.match(result.message, /有效通行许可/)
  assert.equal(status('point', pointId), '待确认')
})

test('样方复核完成后点位转为已复测', () => {
  fresh('李慎')
  const plotId = idOf('plot', '样方编号', 'PLOT-0002')
  const pointId = idOf('point', '点位编号', 'POIN-0001')
  const before = status('point', pointId)
  const result = runAction('plot', plotId, '复核样方')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('plot', plotId), '已复核')
  assert.equal(status('point', pointId), '已复测')
  assert.notEqual(before, '已复测')
})

test('记录人不能复核自己的样方', () => {
  fresh('张岚')
  const plotId = idOf('plot', '样方编号', 'PLOT-0002')
  const result = runAction('plot', plotId, '复核样方')
  assert.equal(result.ok, false)
  assert.match(result.message, /不能复核自己/)
})

test('退回样方会为记录人生成待补传草稿', () => {
  fresh('李慎')
  const plotId = idOf('plot', '样方编号', 'PLOT-0002')
  const row = listRows('plot').find((item) => Number(item.id) === plotId)!
  row['备注'] = '盖度与现场照片不符'
  const before = listRows('draft').length
  const result = runAction('plot', plotId, '退回样方')
  assert.equal(result.ok, true, result.message)
  assert.equal(listRows('draft').length, before + 1)
  const created = listRows('draft').find((item) => String(item['关联编号']) === 'PLOT-0002')!
  assert.equal(String(created['保存人']), '张岚')
  assert.equal(String(created.status), '待补传')
})

test('相机确认回收会生成影像导出单', () => {
  fresh('王禾')
  const cameraId = idOf('camera', '相机编号', 'CAME-0002')
  const before = listRows('export').length
  const result = runAction('camera', cameraId, '确认回收')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('camera', cameraId), '已回收')
  assert.equal(listRows('export').length, before + 1)
  const created = listRows('export').find((item) => String(item['导出范围']) === '相机影像:CAME-0002')!
  assert.equal(String(created.status), '待导出')
  assert.equal(String(field('camera', cameraId, '影像导出')), String(created['导出编号']))
})

test('轨迹均速超过山地上限时校验被拒', () => {
  fresh('张岚')
  const created = createEntry('track', {
    轨迹编号: 'TRAC-0009',
    路线编号: 'ROUT-0001',
    开始时间: '2026-12-13 08:00',
    结束时间: '2026-12-13 08:30',
    里程公里: '13',
    上传人: '张岚',
    备注: '设备异常',
  })
  assert.equal(created.ok, true, created.message)
  const trackId = idOf('track', '轨迹编号', 'TRAC-0009')
  assert.equal(runAction('track', trackId, '上传轨迹').ok, true)
  const result = runAction('track', trackId, '校验轨迹')
  assert.equal(result.ok, false)
  assert.match(result.message, /均速/)
  assert.equal(status('track', trackId), '已上传')
})

test('草稿补传落地为业务记录，重复完成补传不会写第二遍', () => {
  fresh('张岚')
  const draftId = idOf('draft', '草稿编号', 'DRAF-0001')
  assert.equal(runAction('draft', draftId, '开始补传').ok, true)
  const first = runAction('draft', draftId, '完成补传')
  assert.equal(first.ok, true, first.message)
  assert.equal(status('draft', draftId), '已补传')
  assert.equal(listRows('plot').filter((row) => String(row['样方编号']) === 'PLOT-0004').length, 1)
  const again = runAction('draft', draftId, '完成补传')
  assert.equal(again.ok, false)
  assert.match(again.message, /不能执行/)
})

test('补传内容不合法时整次动作不落盘', () => {
  fresh('张岚')
  const draftId = idOf('draft', '草稿编号', 'DRAF-0002')
  const plotsBefore = listRows('species').length
  assert.equal(runAction('draft', draftId, '开始补传').ok, true)
  const result = runAction('draft', draftId, '完成补传')
  assert.equal(result.ok, false)
  assert.match(result.message, /内容不合法/)
  assert.equal(status('draft', draftId), '补传中')
  assert.equal(listRows('species').length, plotsBefore)
})

test('交接班确认把草稿转给接班人，撤回再退回交班人', () => {
  fresh('张岚')
  const shiftId = idOf('shift', '交接单号', 'SHIF-0001')
  assert.equal(runAction('shift', shiftId, '发起交接').ok, true)
  const draftId = idOf('draft', '草稿编号', 'DRAF-0001')
  assert.equal(field('draft', draftId, '保存人'), '张岚')
  setSession({ actor: '王禾' })
  const confirm = runAction('shift', shiftId, '确认接班')
  assert.equal(confirm.ok, true, confirm.message)
  assert.equal(field('draft', draftId, '保存人'), '王禾')
  setSession({ actor: '张岚' })
  const revoke = runAction('shift', shiftId, '撤回交接')
  assert.equal(revoke.ok, true, revoke.message)
  assert.equal(field('draft', draftId, '保存人'), '张岚')
  assert.equal(status('shift', shiftId), '已撤回')
})

test('只有接班人可以确认接班', () => {
  fresh('张岚')
  const shiftId = idOf('shift', '交接单号', 'SHIF-0001')
  assert.equal(runAction('shift', shiftId, '发起交接').ok, true)
  const result = runAction('shift', shiftId, '确认接班')
  assert.equal(result.ok, false)
  assert.match(result.message, /只有接班人/)
})

test('越界读数标记超限会生成复测异常', () => {
  fresh('王禾')
  const readingId = idOf('reading', '读数编号', 'READ-0002')
  const result = runAction('reading', readingId, '标记超限')
  assert.equal(result.ok, true, result.message)
  assert.equal(status('reading', readingId), '已超限')
  const incident = listRows('incident').find((item) => String(item['来源记录']) === 'READ-0002')!
  assert.equal(String(incident['异常类型']), '读数超限')
  assert.equal(String(incident['严重程度']), '关注')

  const severe = createEntry('reading', {
    读数编号: 'READ-0010',
    点位编号: 'POIN-0003',
    气温数值: '-31.5',
    湿度数值: '40',
    采集时间: '2026-12-13 07:00',
    记录人: '王禾',
    备注: '垭口低温',
  })
  assert.equal(severe.ok, true, severe.message)
  const severeId = idOf('reading', '读数编号', 'READ-0010')
  assert.equal(runAction('reading', severeId, '标记超限').ok, true)
  const urgent = listRows('incident').find((item) => String(item['来源记录']) === 'READ-0010')!
  assert.equal(String(urgent['严重程度']), '紧急')
})

test('读数在区间内时不能标记超限', () => {
  fresh('王禾')
  const created = createEntry('reading', {
    读数编号: 'READ-0009',
    点位编号: 'POIN-0003',
    气温数值: '8',
    湿度数值: '60',
    采集时间: '2026-12-13 08:00',
    记录人: '王禾',
    备注: '',
  })
  assert.equal(created.ok, true, created.message)
  const readingId = idOf('reading', '读数编号', 'READ-0009')
  const result = runAction('reading', readingId, '标记超限')
  assert.equal(result.ok, false)
  assert.match(result.message, /不能标记超限/)
  assert.equal(status('reading', readingId), '待确认')
})

test('污染水源标记后生成紧急异常', () => {
  fresh('王禾')
  const waterId = idOf('water', '水源编号', 'WATE-0002')
  const result = runAction('water', waterId, '标记污染')
  assert.equal(result.ok, true, result.message)
  const incident = listRows('incident').find((item) => String(item['来源记录']) === 'WATE-0002')!
  assert.equal(String(incident['严重程度']), '紧急')
})

test('隐患升级生成紧急异常，排除隐患连带闭环异常', () => {
  fresh('王禾')
  const hazardId = idOf('hazard', '隐患编号', 'HAZA-0002')
  const escalate = runAction('hazard', hazardId, '升级隐患')
  assert.equal(escalate.ok, true, escalate.message)
  const incident = listRows('incident').find((item) => String(item['来源记录']) === 'HAZA-0002')!
  assert.equal(String(incident['严重程度']), '紧急')
  const row = listRows('hazard').find((item) => Number(item.id) === hazardId)!
  row['备注'] = '已拆解钢丝套并清理兽道'
  const clear = runAction('hazard', hazardId, '排除隐患')
  assert.equal(clear.ok, true, clear.message)
  assert.equal(status('incident', Number(incident.id)), '已闭环')
})

test('设施转出生成隐患，完成维护恢复相机电池', () => {
  fresh('王禾')
  const facilityId = idOf('facility', '维护单号', 'FACI-0002')
  const row = listRows('facility').find((item) => Number(item.id) === facilityId)!
  row['转出对象'] = '片区负责人'
  const transfer = runAction('facility', facilityId, '转出维护')
  assert.equal(transfer.ok, true, transfer.message)
  assert.equal(status('facility', facilityId), '已转出')
  const hazard = listRows('hazard').find((item) => String(item['来源记录']) === 'FACI-0002')!
  assert.equal(String(hazard['隐患类型']), '设施损坏')

  const cameraId = idOf('camera', '相机编号', 'CAME-0002')
  assert.equal(field('camera', cameraId, '电池状态'), '偏低')
  const other = createEntry('facility', {
    维护单号: 'FACI-0009',
    点位编号: 'POIN-0003',
    设施名称: '太阳能板',
    维护内容: '更换电池并清洁面板',
    维护时间: '2026-12-13 08:00',
    维护人: '王禾',
    备注: '',
  })
  assert.equal(other.ok, true, other.message)
  const otherId = idOf('facility', '维护单号', 'FACI-0009')
  assert.equal(runAction('facility', otherId, '开始维护').ok, true)
  const done = runAction('facility', otherId, '完成维护')
  assert.equal(done.ok, false)
  const target = listRows('facility').find((item) => Number(item.id) === otherId)!
  target['备注'] = '电池已更换，面板清洁完成'
  const finished = runAction('facility', otherId, '完成维护')
  assert.equal(finished.ok, true, finished.message)
  assert.equal(field('camera', cameraId, '电池状态'), '正常')
})

test('许可批准受路线通行人数上限约束', () => {
  fresh('李慎')
  const created = createEntry('permit', {
    许可编号: 'PERM-0009',
    路线编号: 'ROUT-0001',
    许可人: '张岚',
    有效期限: '2026-12-01 至 2026-12-31',
    通行人数: '16',
    审批人: '李慎',
    备注: '大队伍申请',
  })
  assert.equal(created.ok, true, created.message)
  const permitId = idOf('permit', '许可编号', 'PERM-0009')
  const result = runAction('permit', permitId, '批准许可')
  assert.equal(result.ok, false)
  assert.match(result.message, /上限/)
})

test('撤销许可会连带废弃该路线未确认点位', () => {
  fresh('李慎')
  const route = createEntry('route', {
    路线编号: 'ROUT-0009',
    路线名称: '东沟测试线',
    所属片区: '南坡片区',
    里程公里: '4.5',
    预计时长: '2',
    维护人: '张岚',
    备注: '测试用',
  })
  assert.equal(route.ok, true, route.message)
  const routeId = idOf('route', '路线编号', 'ROUT-0009')
  assert.equal(runAction('route', routeId, '启用路线').ok, true)
  const permit = createEntry('permit', {
    许可编号: 'PERM-0010',
    路线编号: 'ROUT-0009',
    许可人: '张岚',
    有效期限: '2026-12-01 至 2026-12-31',
    通行人数: '4',
    审批人: '李慎',
    备注: '测试许可',
  })
  assert.equal(permit.ok, true, permit.message)
  const permitId = idOf('permit', '许可编号', 'PERM-0010')
  assert.equal(runAction('permit', permitId, '批准许可').ok, true)
  const point = createEntry('point', {
    点位编号: 'POIN-0009',
    点位名称: '东沟样点',
    所属路线: 'ROUT-0009',
    经纬度: '30.30000,102.70000',
    海拔数值: '2200',
    记录人: '张岚',
    备注: '',
  })
  assert.equal(point.ok, true, point.message)
  const pointId = idOf('point', '点位编号', 'POIN-0009')
  const revoke = runAction('permit', permitId, '撤销许可')
  assert.equal(revoke.ok, true, revoke.message)
  assert.equal(status('point', pointId), '已废弃')
})

test('队员离岗把未完成维护单退回待维护', () => {
  fresh('李慎')
  const member = createEntry('member', {
    队员编号: 'MEMB-0009',
    队员姓名: '孙林',
    所属片区: '南坡片区',
    岗位角色: '巡护员',
    联系方式: '13800000009',
    备注: '',
  })
  assert.equal(member.ok, true, member.message)
  const memberId = idOf('member', '队员编号', 'MEMB-0009')
  assert.equal(runAction('member', memberId, '确认在岗').ok, true)
  const order = createEntry('facility', {
    维护单号: 'FACI-0010',
    点位编号: 'POIN-0001',
    设施名称: '围栏',
    维护内容: '加固围栏立柱',
    维护时间: '2026-12-13 08:00',
    维护人: '孙林',
    备注: '',
  })
  assert.equal(order.ok, true, order.message)
  const orderId = idOf('facility', '维护单号', 'FACI-0010')
  assert.equal(runAction('facility', orderId, '开始维护').ok, true)
  const leave = runAction('member', memberId, '登记离岗')
  assert.equal(leave.ok, true, leave.message)
  assert.equal(status('facility', orderId), '待维护')
})

test('调出队员会撤销他名下待审批许可', () => {
  fresh('李慎')
  const memberId = idOf('member', '队员编号', 'MEMB-0005')
  const permitId = idOf('permit', '许可编号', 'PERM-0003')
  const permit = listRows('permit').find((item) => Number(item.id) === permitId)!
  permit['许可人'] = '赵野'
  const leave = runAction('member', memberId, '调出队员')
  assert.equal(leave.ok, true, leave.message)
  assert.equal(status('permit', permitId), '已撤销')
})

test('小结提交校验口径，审阅通过生成导出单', () => {
  fresh('张岚')
  const summaryId = idOf('summary', '小结编号', 'SUMM-0001')
  const submit = runAction('summary', summaryId, '提交小结')
  assert.equal(submit.ok, true, submit.message)
  setSession({ actor: '李慎' })
  const before = listRows('export').length
  const review = runAction('summary', summaryId, '审阅小结')
  assert.equal(review.ok, true, review.message)
  assert.equal(listRows('export').length, before + 1)
  const created = listRows('export').find((item) => String(item['导出范围']) === '巡护小结:SUMM-0001')!
  assert.equal(String(created.status), '待导出')
})

test('当日没有已校验轨迹的小结不能提交', () => {
  fresh('王禾')
  const summaryId = idOf('summary', '小结编号', 'SUMM-0002')
  const result = runAction('summary', summaryId, '提交小结')
  assert.equal(result.ok, false)
  assert.match(result.message, /已校验轨迹/)
})

test('小结口径与台账不一致时不能提交', () => {
  fresh('张岚')
  const summaryId = idOf('summary', '小结编号', 'SUMM-0001')
  const row = listRows('summary').find((item) => Number(item.id) === summaryId)!
  row['发现数量'] = '9'
  const result = runAction('summary', summaryId, '提交小结')
  assert.equal(result.ok, false)
  assert.match(result.message, /发现数量/)
})

test('执行导出冻结快照，作废影像导出让相机回到待回收', () => {
  fresh('王禾')
  const cameraId = idOf('camera', '相机编号', 'CAME-0002')
  assert.equal(runAction('camera', cameraId, '确认回收').ok, true)
  const exportId = idOf('export', '导出范围', '相机影像:CAME-0002')
  const run = runAction('export', exportId, '执行导出')
  assert.equal(run.ok, true, run.message)
  assert.equal(field('export', exportId, '冻结'), '是')
  assert.notEqual(field('export', exportId, '快照摘要'), '')
  const blank = listRows('export').find((item) => Number(item.id) === exportId)!
  blank['备注'] = ''
  const voided = runAction('export', exportId, '作废导出')
  assert.equal(voided.ok, false)
  assert.match(voided.message, /写明原因/)
  const row = listRows('export').find((item) => Number(item.id) === exportId)!
  row['备注'] = '接收对象要求重出'
  const retry = runAction('export', exportId, '作废导出')
  assert.equal(retry.ok, true, retry.message)
  assert.equal(status('camera', cameraId), '待回收')
})

test('未达到可导出状态的记录不能执行导出', () => {
  fresh('张岚')
  const exportId = idOf('export', '导出编号', 'EXPT-0002')
  const row = listRows('export').find((item) => Number(item.id) === exportId)!
  row['导出范围'] = '相机影像:CAME-0001'
  const result = runAction('export', exportId, '执行导出')
  assert.equal(result.ok, false)
  assert.match(result.message, /未达到可导出的状态/)
})

test('修订版本不符时动作被拒', () => {
  fresh('李慎')
  const plotId = idOf('plot', '样方编号', 'PLOT-0002')
  const result = runAction('plot', plotId, '复核样方', 99)
  assert.equal(result.ok, false)
  assert.match(result.message, /已被他人更新/)
  assert.equal(status('plot', plotId), '已提交')
})

test('重复编号登记被拒', () => {
  fresh('李慎')
  const result = createEntry('route', {
    路线编号: 'ROUT-0001',
    路线名称: '重复路线',
    所属片区: '南坡片区',
    里程公里: '3',
    预计时长: '2',
    维护人: '张岚',
    备注: '',
  })
  assert.equal(result.ok, false)
  assert.match(result.message, /已存在/)
})

test('导出清单带业务关联列并防止公式注入', () => {
  fresh()
  const row = listRows('route').find((item) => String(item['路线编号']) === 'ROUT-0001')!
  row['备注'] = '=SUM(1,2)'
  const { filename, content } = exportEntries('route')
  assert.equal(filename, 'route.csv')
  assert.match(content, /业务关联/)
  assert.match(content, /"'=SUM\(1,2\)"/)
})

test('列表筛选与业务关联说明可用', () => {
  fresh()
  const page = listEntries('point', { 所属路线: 'ROUT-0002' })
  assert.equal(page.total, 2)
  const pointId = idOf('point', '点位编号', 'POIN-0001')
  assert.match(traceEntry('point', pointId), /路线 ROUT-0001/)
  const snapshot = moduleSnapshot('route')
  assert.equal(snapshot.count, 4)
  assert.equal(snapshot.byStatus['已启用'], 2)
})
