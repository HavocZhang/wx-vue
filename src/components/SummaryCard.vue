<script setup lang="ts">
import { computed, ref } from "vue";
import { onHide, onResize, onShow } from "@wx-vue/wechat";
import StatusBadge from "./StatusBadge.vue";

const props = defineProps<{
  count: number;
  query: string;
}>();
const emit = defineEmits<{
  change: [value: number];
}>();

const summary = computed(() => `${props.query || "all"}:${props.count}`);
const pageState = ref("page-created");

onShow(() => {
  pageState.value = "page-show";
});

onHide(() => {
  pageState.value = "page-hide";
});

onResize((event) => {
  pageState.value = `page-resize:${event.size.windowWidth}`;
});

function requestIncrement() {
  emit("change", props.count + 1);
}
</script>

<template>
  <view class="summary-card">
    <slot />
    <text class="summary-title">Local Vue component</text>
    <text>{{ summary }}</text>
    <text>{{ pageState }}</text>
    <StatusBadge :label="summary" />
    <text v-if="props.query">query: {{ props.query }}</text>
    <text v-else>no query</text>
    <button size="mini" @tap="requestIncrement">emit change</button>
    <slot name="footer" />
  </view>
</template>

<style>
.summary-card {
  display: flex;
  width: 100%;
  padding: 24rpx;
  box-sizing: border-box;
  flex-direction: column;
  gap: 12rpx;
  border-radius: 20rpx;
  background: #e0e7ff;
  color: #3730a3;
}

.summary-title {
  font-weight: 600;
}
</style>
