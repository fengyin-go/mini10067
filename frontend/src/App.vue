<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">野外巡护记录</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">巡护员在无网络的山地按路线记录点位观察与样方数据，回到驻地后补传草稿并与接班人核对。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "巡护路线", path: "/route" }, { label: "观察点位", path: "/point" }, { label: "样方记录", path: "/plot" }, { label: "相机陷阱", path: "/camera" }, { label: "轨迹上传", path: "/track" }, { label: "离线草稿", path: "/draft" }, { label: "交接班", path: "/shift" }, { label: "异常上报", path: "/incident" }, { label: "物资携带", path: "/gear" }, { label: "环境读数", path: "/reading" }, { label: "物种记录", path: "/species" }, { label: "痕迹记录", path: "/sign" }, { label: "巢穴记录", path: "/nest" }, { label: "水源记录", path: "/water" }, { label: "隐患记录", path: "/hazard" }, { label: "设施维护", path: "/facility" }, { label: "通行许可", path: "/permit" }, { label: "巡护队员", path: "/member" }, { label: "巡护小结", path: "/summary" }, { label: "导出记录", path: "/export" }]
</script>
