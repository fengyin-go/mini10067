# 野外巡护记录

巡护员在无网络的山地按路线记录点位观察与样方数据，回到驻地后补传草稿并与接班人核对。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5213/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 巡护路线 | `route` | 路线 | 路线编号、路线名称、所属片区 |
| 观察点位 | `point` | 点位 | 点位编号、点位名称、所属路线 |
| 样方记录 | `plot` | 样方 | 样方编号、点位编号、样方面积 |
| 相机陷阱 | `camera` | 相机 | 相机编号、点位编号、安装时间 |
| 轨迹上传 | `track` | 轨迹 | 轨迹编号、路线编号、开始时间 |
| 离线草稿 | `draft` | 草稿 | 草稿编号、记录类型、关联编号 |
| 交接班 | `shift` | 交接单 | 交接单号、班次名称、交班人 |
| 异常上报 | `incident` | 异常单 | 异常编号、点位编号、异常类型 |
| 物资携带 | `gear` | 物资 | 物资编号、物资名称、携带数量 |
| 环境读数 | `reading` | 环境读数 | 读数编号、点位编号、气温数值 |
| 物种记录 | `species` | 物种 | 记录编号、点位编号、物种名称 |
| 痕迹记录 | `sign` | 痕迹 | 痕迹编号、点位编号、痕迹类型 |
| 巢穴记录 | `nest` | 巢穴 | 巢穴编号、点位编号、物种名称 |
| 水源记录 | `water` | 水源 | 水源编号、点位编号、水源类型 |
| 隐患记录 | `hazard` | 隐患 | 隐患编号、点位编号、隐患类型 |
| 设施维护 | `facility` | 维护单 | 维护单号、点位编号、设施名称 |
| 通行许可 | `permit` | 许可 | 许可编号、路线编号、许可人 |
| 巡护队员 | `member` | 队员 | 队员编号、队员姓名、所属片区 |
| 巡护小结 | `summary` | 小结 | 小结编号、路线编号、巡护日期 |
| 导出记录 | `export` | 导出记录 | 导出编号、导出范围、导出格式 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `wild-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。
