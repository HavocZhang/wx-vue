import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const files = [
  "dist/app.js",
  "dist/app.json",
  "dist/app.wxss",
  "dist/project.config.json",
  "dist/pages/index/index.js",
  "dist/pages/index/index.json",
  "dist/pages/index/index.wxml",
  "dist/pages/index/index.wxss",
  "dist/pages/about/index.js",
  "dist/pages/about/index.json",
  "dist/pages/about/index.wxml",
  "dist/pages/about/index.wxss",
  "dist/pages/benchmark/index.js",
  "dist/pages/benchmark/index.json",
  "dist/pages/benchmark/index.wxml",
  "dist/pages/benchmark/index.wxss",
  "dist/pages/compatibility/index.js",
  "dist/pages/compatibility/index.json",
  "dist/pages/compatibility/index.wxml",
  "dist/pages/compatibility/index.wxss",
  "dist/packages/demo/pages/index/index.js",
  "dist/packages/demo/pages/index/index.json",
  "dist/packages/demo/pages/index/index.wxml",
  "dist/packages/demo/pages/index/index.wxss",
  "dist/assets/wx-vue-mark.svg",
  "dist/components/SummaryCard.js",
  "dist/components/SummaryCard.json",
  "dist/components/SummaryCard.wxml",
  "dist/components/SummaryCard.wxss",
  "dist/components/StatusBadge.js",
  "dist/components/StatusBadge.json",
  "dist/components/StatusBadge.wxml",
  "dist/components/StatusBadge.wxss",
];

for (const file of files) {
  if (!existsSync(file)) {
    throw new Error(`Missing build output: ${file}`);
  }
}

const wxml = readFileSync("dist/pages/index/index.wxml", "utf8");
const appWxss = readFileSync("dist/app.wxss", "utf8");
const compatibilityWxml = readFileSync("dist/pages/compatibility/index.wxml", "utf8");
const compatibilityWxss = readFileSync("dist/pages/compatibility/index.wxss", "utf8");
const moduleCardClass = compatibilityWxss.match(/\.(wxm-[\w-]+-moduleCard)\s*\{/)?.[1];
const moduleActiveClass = compatibilityWxss.match(/\.(wxm-[\w-]+-moduleActive)\s*\{/)?.[1];
if (!appWxss.includes("background-color: #f8fafc")) {
  throw new Error("Generated app.wxss is missing App.vue global styles");
}

if (
  !wxml.startsWith('<block wx:if="{{__wxVueReady}}">') ||
  !wxml.includes("{{counter.count}}") ||
  !wxml.includes('bindtap="__e"') ||
  !wxml.includes('bindinput="__m"') ||
  !wxml.includes('wx:if="{{showList}}"') ||
  !wxml.includes('wx:for="{{items}}"') ||
  !wxml.includes('wx:key="id"') ||
  !wxml.includes('data-ea0="{{item.id}}"') ||
  !wxml.includes('slot="footer"') ||
  !wxml.includes("{{selectedId > 0 ? 'highlighted' : ''}}") ||
  !wxml.includes('wx:if="{{counter.count >= 5 && showList}}"') ||
  !wxml.includes("border-color: {{accentColor}}") ||
  !wxml.includes("{{counter.count * 2 + selectedId}}") ||
  !wxml.includes("<summary-card")
) {
  throw new Error("Generated WXML is missing a compiler/runtime feature");
}

if (wxml.includes("&gt;") || wxml.includes("&amp;&amp;")) {
  throw new Error("Generated WXML escaped operators inside template expressions");
}

if (
  compatibilityWxml.includes("data-v-") ||
  !compatibilityWxss.includes(".compatibility-page {") ||
  !compatibilityWxss.includes(".compatibility-note {") ||
  !compatibilityWxss.includes('url("data:image/svg+xml;base64,') ||
  !moduleCardClass ||
  !moduleActiveClass ||
  !compatibilityWxml.includes(`class="${moduleCardClass}"`) ||
  !compatibilityWxml.includes(`{{visible ? '${moduleActiveClass}' : ''}}`) ||
  !compatibilityWxml.includes("<scroll-view") ||
  !compatibilityWxml.includes('scroll-top="{{scrollTop}}"') ||
  !compatibilityWxml.includes('data-state="{{status}}"') ||
  !compatibilityWxml.includes('bindscroll="__e"') ||
  !compatibilityWxml.includes('capture-catch:touchstart="__e"') ||
  !compatibilityWxml.includes("{{visible ? '' : 'display: none;'}}") ||
  !compatibilityWxml.includes("<swiper") ||
  !compatibilityWxml.includes("<swiper-item") ||
  !compatibilityWxml.includes("<form") ||
  !compatibilityWxml.includes("<switch") ||
  !compatibilityWxml.includes("<picker") ||
  !compatibilityWxml.includes("<navigator")
) {
  throw new Error("Generated compatibility page is missing native component features");
}

for (const file of [
  "dist/app.json",
  "dist/project.config.json",
  "dist/pages/index/index.json",
  "dist/components/SummaryCard.json",
  "dist/components/StatusBadge.json",
]) {
  JSON.parse(readFileSync(file, "utf8"));
}

const pageConfig = JSON.parse(readFileSync("dist/pages/index/index.json", "utf8"));
const appConfig = JSON.parse(readFileSync("dist/app.json", "utf8"));
const componentConfig = JSON.parse(readFileSync("dist/components/SummaryCard.json", "utf8"));
const componentWxml = readFileSync("dist/components/SummaryCard.wxml", "utf8");
const nestedComponentWxml = readFileSync("dist/components/StatusBadge.wxml", "utf8");
if (
  JSON.stringify(appConfig.pages) !==
    JSON.stringify([
      "pages/index/index",
      "pages/about/index",
      "pages/benchmark/index",
      "pages/compatibility/index",
    ]) ||
  JSON.stringify(appConfig.subPackages) !==
    JSON.stringify([{ root: "packages/demo", pages: ["pages/index/index"], name: "demo" }]) ||
  pageConfig.usingComponents?.["summary-card"] !== "/components/SummaryCard" ||
  componentConfig.component !== true ||
  componentConfig.options?.multipleSlots !== true ||
  !componentWxml.includes("<slot>") ||
  !componentWxml.includes('<slot name="footer">') ||
  !componentWxml.startsWith('<block wx:if="{{__wxVueReady}}">') ||
  !nestedComponentWxml.startsWith('<block wx:if="{{__wxVueReady}}">') ||
  componentConfig.usingComponents?.["status-badge"] !== "/components/StatusBadge"
) {
  throw new Error("Generated component configuration is invalid");
}

let pageOptions;
let componentOptions;
let appOptions;
let pullDownStops = 0;
globalThis.App = (options) => {
  appOptions = options;
};
globalThis.Page = (options) => {
  pageOptions = options;
};
globalThis.Component = (options) => {
  componentOptions = options;
};
globalThis.wx = {
  stopPullDownRefresh() {
    pullDownStops += 1;
  },
};

await import(`${pathToFileURL("dist/app.js").href}?smoke=${Date.now()}`);
await import(`${pathToFileURL("dist/pages/index/index.js").href}?smoke=${Date.now()}`);
await import(`${pathToFileURL("dist/components/SummaryCard.js").href}?smoke=${Date.now()}`);
const summaryComponentOptions = componentOptions;
componentOptions = undefined;
await import(`${pathToFileURL("dist/components/StatusBadge.js").href}?smoke=${Date.now()}`);
const statusComponentOptions = componentOptions;

if (!appOptions || !pageOptions || !summaryComponentOptions || !statusComponentOptions) {
  throw new Error(
    "The built app, page or recursive components did not register with WeChat globals",
  );
}
const app = {};
appOptions.onLaunch.call(app, { scene: 1001 });
if (app.lifecycle !== "launch:1001") {
  throw new Error(`Unexpected app launch state: ${JSON.stringify(app)}`);
}
appOptions.onShow.call(app, { scene: 1001 });
appOptions.onHide.call(app);
appOptions.onError.call(app, "smoke-error");
if (app.lifecycle !== "hide" || app.lastError !== "smoke-error") {
  throw new Error(`Unexpected app lifecycle state: ${JSON.stringify(app)}`);
}
if (
  pageOptions.data.__wxVueReady !== false ||
  summaryComponentOptions.data.__wxVueReady !== false ||
  statusComponentOptions.data.__wxVueReady !== false
) {
  throw new Error("Built entries do not start behind the runtime readiness gate");
}

const updates = [];
const page = {
  setData(value) {
    updates.push(value);
  },
};

pageOptions.onLoad.call(page, { source: "smoke" });
pageOptions.onShow.call(page);
pageOptions.onReady.call(page);
pageOptions.onResize.call(page, { size: { windowWidth: 390, windowHeight: 844 } });
pageOptions.onTabItemTap.call(page, {
  index: "0",
  pagePath: "pages/index/index",
  text: "Home",
});
pageOptions.onPullDownRefresh.call(page);
await Promise.resolve();
pageOptions.__e.call(page, {
  currentTarget: { dataset: { eid: "e0" } },
});
pageOptions.__e.call(page, {
  currentTarget: { dataset: { eid: "e1" } },
});
pageOptions.__m.call(page, {
  currentTarget: { dataset: { mid: "m0" } },
  detail: { value: "  rust  " },
});
pageOptions.__e.call(page, {
  currentTarget: { dataset: { eid: "e2" } },
});
pageOptions.__e.call(page, {
  currentTarget: { dataset: { eid: "e3", ea0: 2 } },
});
pageOptions.__e.call(page, {
  currentTarget: { dataset: { eid: "e4" } },
  detail: 9,
});
pageOptions.onReachBottom.call(page);
pageOptions.onPageScroll.call(page, { scrollTop: 160 });
const shareResult = pageOptions.onShareAppMessage.call(page, { from: "menu" });
const timelineResult = pageOptions.onShareTimeline.call(page);
const favoriteResult = pageOptions.onAddToFavorites.call(page, { webviewUrl: "docs" });
await Promise.resolve();
await Promise.resolve();
await Promise.resolve();
pageOptions.onHide.call(page);
await Promise.resolve();
pageOptions.onUnload.call(page);

const state = Object.assign({}, ...updates);
const batchedCounterUpdate = updates.some(
  (update) => update["counter.count"] === 9 && update.doubled === 18,
);

if (
  updates.at(0)?.["counter.count"] !== 0 ||
  updates.at(0)?.doubled !== 0 ||
  updates.at(0)?.mounted !== true ||
  updates.at(0)?.__wxVueReady !== true ||
  state["counter.count"] !== 9 ||
  state.doubled !== 18 ||
  state.queryText !== "rust" ||
  state.showList !== false ||
  state.selectedId !== 2 ||
  state.scrollTop !== 160 ||
  state.items?.length !== 4 ||
  state.lifecycle !== "hide" ||
  !batchedCounterUpdate ||
  pullDownStops !== 1 ||
  shareResult?.title !== "Wx Vue 9" ||
  timelineResult?.title !== "Wx Vue Timeline 9" ||
  favoriteResult?.title !== "Wx Vue Favorite 9"
) {
  throw new Error(`Unexpected runtime updates: ${JSON.stringify(updates)}`);
}

const componentUpdates = [];
const componentEvents = [];
const component = {
  properties: { count: 9, query: "rust" },
  setData(value) {
    componentUpdates.push(value);
  },
  triggerEvent(name, detail) {
    componentEvents.push({ name, detail });
  },
};
summaryComponentOptions.lifetimes.attached.call(component);
summaryComponentOptions.methods.__e.call(component, {
  currentTarget: { dataset: { eid: "e0" } },
});
summaryComponentOptions.properties.count.observer.call(component, 2);
summaryComponentOptions.properties.query.observer.call(component, "");
summaryComponentOptions.pageLifetimes.show.call(component);
summaryComponentOptions.pageLifetimes.resize.call(component, {
  size: { windowWidth: 375, windowHeight: 667 },
});
summaryComponentOptions.pageLifetimes.hide.call(component);
await Promise.resolve();
await Promise.resolve();
summaryComponentOptions.lifetimes.detached.call(component);

const componentState = Object.assign({}, ...componentUpdates);
if (
  componentUpdates[0]?.__wxVueReady !== true ||
  componentState.summary !== "all:2" ||
  componentState["props.query"] !== "" ||
  componentState.pageState !== "page-hide"
) {
  throw new Error(`Unexpected component updates: ${JSON.stringify(componentUpdates)}`);
}
if (componentEvents.at(0)?.name !== "change" || componentEvents.at(0)?.detail !== 10) {
  throw new Error(`Unexpected component events: ${JSON.stringify(componentEvents)}`);
}
if (!statusComponentOptions.properties.label) {
  throw new Error("Recursive component props were not generated");
}

delete globalThis.Page;
delete globalThis.Component;
delete globalThis.App;
delete globalThis.wx;
console.log("Build smoke test passed: App, auto pages, routing, components and reactivity");
