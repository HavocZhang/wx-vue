<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, usePageQuery, useWx } from "@wx-vue/wechat";

const count = ref(0);
const doubled = computed(() => count.value * 2);
const source = ref("direct");
const query = usePageQuery<{ source?: string }>();
const wx = useWx();

function increment() {
  count.value += 1;
}

function showGreeting() {
  wx.showToast?.({ title: `Count: ${count.value}`, icon: "none" });
}

onLoad((options) => {
  source.value = options.source ?? query.source ?? "direct";
});
</script>

<template>
  <view class="page">
    <text class="title">Vue + Rust + Vite+</text>
    <text class="count">{{ count }}</text>
    <text class="meta">double: {{ doubled }}</text>
    <text class="meta">source: {{ source }}</text>
    <button type="primary" @tap="increment">增加</button>
    <button @tap="showGreeting">调用微信 API</button>
  </view>
</template>

<style scoped>
.page {
  display: flex;
  min-height: 100vh;
  padding: 96rpx 48rpx;
  box-sizing: border-box;
  flex-direction: column;
  align-items: center;
  gap: 32rpx;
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

.meta {
  color: #64748b;
  font-size: 28rpx;
}

button {
  width: 360rpx;
}
</style>
