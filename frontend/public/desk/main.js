import { $, action, list, notify } from "./client.js";

// 现场草稿先写在这台设备上；补传内容与业务模块「离线草稿」用同一种「字段=值；字段=值」写法。
const STORE = "patrol-drafts";
const DRAFT_KEY = "patrol-desk-form";

const TYPE_FIELDS = {
  样方: ["样方编号", "点位编号", "样方面积", "植被盖度", "记录时间", "记录人"],
  物种: ["记录编号", "点位编号", "物种名称", "个体数量", "观察方式", "记录人"],
  痕迹: ["痕迹编号", "点位编号", "痕迹类型", "尺寸描述", "发现时间", "记录人"],
  巢穴: ["巢穴编号", "点位编号", "物种名称", "巢穴位置", "发现时间", "记录人"],
  水源: ["水源编号", "点位编号", "水源类型", "水量描述", "水质状况", "记录人"],
  隐患: ["隐患编号", "点位编号", "隐患类型", "影响范围", "发现时间", "记录人"],
  环境读数: ["读数编号", "点位编号", "气温数值", "湿度数值", "采集时间", "记录人"],
  轨迹: ["轨迹编号", "路线编号", "开始时间", "结束时间", "里程公里", "上传人"],
};

const CODE_PREFIX = {
  样方: "PLOT",
  物种: "SPEC",
  痕迹: "SIGN",
  巢穴: "NEST",
  水源: "WATE",
  隐患: "HAZA",
  环境读数: "READ",
  轨迹: "TRAC",
};

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("patrol-desk-v1", 1);
  request.onupgradeneeded = () =>
    request.result.createObjectStore(STORE, { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function readAll() {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onsuccess = () =>
      resolve(request.result.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
    request.onerror = () => reject(request.error);
  });
}

async function write(row) {
  const db = await database;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(row);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("本机存储不可用"));
  });
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function stamp(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function nextCode(kind) {
  const prefix = CODE_PREFIX[kind];
  const tail = String(Math.floor(Math.random() * 9000) + 1000);
  return `${prefix}-${tail}`;
}

let form = { id: crypto.randomUUID(), kind: "样方", values: {}, note: "", point: null };
try {
  Object.assign(form, JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}"));
} catch {
  notify("未能恢复上次填写的草稿", true);
}
if (!TYPE_FIELDS[form.kind]) form.kind = "样方";

function coordinates(point) {
  return point
    ? `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}（±${Math.round(point.accuracy)} 米）`
    : "尚未定位";
}

function buildFields() {
  const kind = $("kind").value;
  const container = $("fields");
  const nodes = TYPE_FIELDS[kind].map((field) => {
    const label = document.createElement("label");
    const text = document.createElement("span");
    text.textContent = field;
    const input = document.createElement("input");
    input.name = field;
    input.autocomplete = "off";
    input.value = form.values[field] || "";
    if (field === "记录时间" || field === "采集时间" || field === "发现时间" || field === "开始时间") {
      input.placeholder = "2026-12-13 09:30";
    }
    if (field === "结束时间") input.placeholder = "2026-12-13 15:30";
    label.append(text, input);
    return label;
  });
  container.replaceChildren(...nodes);
}

function readForm() {
  const kind = $("kind").value;
  const values = {};
  for (const input of $("fields").querySelectorAll("input")) {
    values[input.name] = input.value.trim();
  }
  form.kind = kind;
  form.values = values;
  form.note = $("note").value;
}

function saveForm() {
  readForm();
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
  } catch {
    notify("草稿写入失败，请检查本机可用空间", true);
  }
}

function payloadOf(kind, values) {
  return TYPE_FIELDS[kind]
    .map((field) => `${field}=${values[field] ?? ""}`)
    .join("；");
}

function fillKind() {
  const select = $("kind");
  select.replaceChildren(
    ...Object.keys(TYPE_FIELDS).map((kind) => {
      const option = document.createElement("option");
      option.value = kind;
      option.textContent = kind;
      option.selected = kind === form.kind;
      return option;
    }),
  );
  buildFields();
}

fillKind();
$("note").value = form.note || "";
$("location").textContent = coordinates(form.point);
$("kind").addEventListener("change", () => {
  form.values = {};
  buildFields();
  saveForm();
});
$("form").addEventListener("input", saveForm);
window.addEventListener("pagehide", saveForm);

action($("locate"), "click", async () => {
  if (!navigator.geolocation) throw new Error("此设备无法定位，可以手工填写点位");
  const active = form;
  const pos = await new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      timeout: 10000,
      enableHighAccuracy: true,
    }),
  );
  if (active !== form) return;
  form.point = {
    lat: pos.coords.latitude,
    lon: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
  };
  $("location").textContent = coordinates(form.point);
  saveForm();
  notify("定位已加入草稿");
});

async function refresh() {
  const rows = await readAll();
  list(
    rows,
    (el, row) => {
      const title = document.createElement("strong");
      const text = document.createElement("p");
      const meta = document.createElement("small");
      const payload = document.createElement("code");
      const controls = document.createElement("div");
      controls.className = "controls";
      title.textContent = `${row.kind} ${row.values[TYPE_FIELDS[row.kind][0]] || "未填编号"} · ${row.status}`;
      text.textContent = row.note || "（无观察笔记）";
      meta.textContent = `${new Date(row.savedAt).toLocaleString()} · ${coordinates(row.point)}`;
      payload.textContent = row.payload;
      for (const [label, next, allowed] of [
        ["开始补传", "补传中", ["待补传"]],
        ["完成补传", "已补传", ["补传中"]],
        ["丢弃草稿", "已丢弃", ["待补传", "补传中"]],
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = label;
        button.disabled = !allowed.includes(row.status);
        button.addEventListener("click", async () => {
          try {
            await write({
              ...row,
              status: next,
              updatedAt: next === "已补传" ? stamp(new Date()) : row.updatedAt,
            });
            await refresh();
            notify(`${row.kind}草稿已${label}`);
          } catch (error) {
            notify(error.message, true);
          }
        });
        controls.append(button);
      }
      el.append(title, text, meta, payload, controls);
    },
    "本机尚无草稿。",
  );
}

action($("form"), "submit", async () => {
  saveForm();
  const kind = form.kind;
  const codeField = TYPE_FIELDS[kind][0];
  if (!form.values[codeField]) form.values[codeField] = nextCode(kind);
  const missing = TYPE_FIELDS[kind].filter((field) => !form.values[field]);
  if (missing.length) throw new Error(`还缺少：${missing.join("、")}`);
  const savedAt = stamp(new Date());
  await write({
    id: form.id,
    kind,
    values: form.values,
    note: form.note,
    point: form.point,
    status: "待补传",
    savedAt,
    updatedAt: "",
    payload: payloadOf(kind, form.values),
  });
  form = { id: crypto.randomUUID(), kind, values: {}, note: "", point: null };
  $("form").reset();
  fillKind();
  $("location").textContent = coordinates(null);
  saveForm();
  await refresh();
  notify("已保存在这台设备，回到驻地后补传");
});

action($("export"), "click", async () => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(await readAll(), null, 2)], {
      type: "application/json",
    }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "patrol-drafts.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

refresh().catch((error) => notify(error.message, true));
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => notify("离线启动未就绪，请联网重开一次", true));
