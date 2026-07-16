<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import {
  onAddToFavorites,
  onHide,
  onLoad,
  onPageScroll,
  onPullDownRefresh,
  onReady,
  onReachBottom,
  onResize,
  onShareAppMessage,
  onShareTimeline,
  onShow,
  onTabItemTap,
  onUnload,
  usePageQuery,
  useRouter,
  useWx,
} from "@wx-vue/wechat";
import SummaryCard from "../../components/SummaryCard.vue";
import { useCounterStore } from "../../stores/counter";

const counter = useCounterStore();
const doubled = computed(() => counter.count * 2);
const mounted = ref(false);
const lifecycle = ref("setup");
const queryText = ref("");
const showList = ref(true);
const selectedId = ref(0);
const accentColor = ref("#2563eb");
const scrollTop = ref(0);
const items = ref([
  { id: 1, title: "Rust template compiler" },
  { id: 2, title: "Vue reactive runtime" },
  { id: 3, title: "WeChat component output" },
]);
const query = usePageQuery<{ source?: string }>();
const wx = useWx();
const router = useRouter();

function toggleList() {
  showList.value = !showList.value;
}

function selectItem(id: number) {
  selectedId.value = id;
}

function handleCountChange(value: number) {
  counter.setCount(value);
}

function openAbout() {
  router.push("/pages/about/index?source=index");
}

function openPackageDemo() {
  router.push("/packages/demo/pages/index/index");
}

function openCompatibility() {
  router.push("/pages/compatibility/index");
}

onMounted(() => {
  mounted.value = true;
});

watch(
  () => counter.count,
  (value) => {
    lifecycle.value = `count:${value}`;
  },
);

onLoad((options) => {
  lifecycle.value = `load:${options.source ?? query.source ?? "direct"}`;
});

onShow(() => {
  lifecycle.value = "show";
});

onReady(() => {
  lifecycle.value = "ready";
});

onResize((event) => {
  lifecycle.value = `resize:${event.size.windowWidth}`;
});

onTabItemTap((event) => {
  lifecycle.value = `tab:${event.index}`;
});

onHide(() => {
  lifecycle.value = "hide";
});

onUnload(() => {
  lifecycle.value = "unload";
});

onPullDownRefresh(() => {
  counter.setCount(0);
  const stop = wx.stopPullDownRefresh;
  if (typeof stop === "function") stop();
});

onReachBottom(() => {
  const id = items.value.length + 1;
  items.value = [...items.value, { id, title: `Loaded item ${id}` }];
});

onPageScroll((event) => {
  scrollTop.value = typeof event.scrollTop === "number" ? event.scrollTop : 0;
});

onShareAppMessage(() => ({
  title: `Wx Vue ${counter.count}`,
  path: "/pages/index/index?source=share",
}));

onShareTimeline(() => ({
  title: `Wx Vue Timeline ${counter.count}`,
  query: `count=${counter.count}`,
}));

onAddToFavorites(() => ({
  title: `Wx Vue Favorite ${counter.count}`,
  query: `count=${counter.count}`,
}));
</script>

<template>
  <view class="page">
    <text class="title">Vue + Pinia + Rust + Vite+</text>
    <text class="count">{{ counter.count }}</text>
    <text class="meta">double: {{ doubled }}</text>
    <text class="meta">lifecycle: {{ lifecycle }}</text>
    <text class="meta">mounted: {{ mounted }}</text>
    <text class="meta">selected: {{ selectedId }}</text>
    <text class="meta">scroll: {{ scrollTop }}</text>

    <view
      class="metrics"
      :class="{ highlighted: selectedId > 0, muted: !showList }"
      :style="{ borderColor: accentColor, fontSize: counter.count + 24 + 'rpx' }"
    >
      <text>{{ counter.count > 5 ? "high" : "normal" }}</text>
      <text>{{ counter.count * 2 + selectedId }}</text>
    </view>
    <text v-if="counter.count >= 5 && showList" class="meta">high and visible</text>
    <button type="primary" @tap="counter.increment">增加</button>
    <button @tap="counter.add(2)">参数事件 +2</button>

    <input v-model.trim="queryText" class="search" placeholder="输入筛选词" />
    <button @tap="toggleList">切换列表</button>

    <view v-if="showList" class="list">
      <view v-for="(item, itemIndex) in items" :key="item.id" class="list-item">
        <text>{{ itemIndex }}</text>
        <text>{{ item.title }}</text>
        <button size="mini" @tap="selectItem(item.id)">选择</button>
      </view>
    </view>
    <text v-else class="empty">列表已隐藏</text>

    <SummaryCard :count="counter.count" :query="queryText" @change="handleCountChange">
      <text>default slot from page</text>
      <template #footer>
        <text>footer count: {{ counter.count }}</text>
      </template>
    </SummaryCard>
    <button @tap="openAbout">打开 About 页面</button>
    <button @tap="openPackageDemo">打开分包示例</button>
    <button @tap="openCompatibility">打开兼容性示例</button>
  </view>
</template>

<style>
.page {
  display: flex;
  min-height: 100vh;
  padding: 96rpx 48rpx;
  box-sizing: border-box;
  flex-direction: column;
  align-items: center;
  gap: 32rpx;
  background: #f6f7fb;
}

.title {
  color: #1f2937;
  font-size: 40rpx;
  font-weight: 600;
}

.count {
  color: #2563eb;
  font-size: 96rpx;
  font-weight: 700;
}

.meta,
.empty {
  color: #64748b;
  font-size: 28rpx;
}

.search,
.list {
  width: 100%;
}

.metrics {
  display: flex;
  padding: 20rpx;
  gap: 20rpx;
  border: 4rpx solid;
  border-radius: 16rpx;
}

.highlighted {
  background: #eff6ff;
}

.muted {
  opacity: 0.6;
}

.search {
  padding: 20rpx 24rpx;
  box-sizing: border-box;
  border: 2rpx solid #cbd5e1;
  border-radius: 16rpx;
  background: #ffffff;
}

.list-item {
  display: flex;
  padding: 16rpx 0;
  gap: 20rpx;
  border-bottom: 2rpx solid #e2e8f0;
}

button {
  width: 320rpx;
}
</style>
