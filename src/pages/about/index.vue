<script setup lang="ts">
import { ref } from "vue";
import { onLoad, usePageQuery, useRouter } from "@wx-vue/wechat";

const query = usePageQuery<{ source?: string }>();
const router = useRouter();
const source = ref("direct");

onLoad(() => {
  source.value = query.source ?? "direct";
});
</script>

<template>
  <view class="about-page">
    <text class="title">About wx-vue</text>
    <text>source: {{ source }}</text>
    <button @tap="router.back()">返回</button>
  </view>
</template>

<style>
.about-page {
  display: flex;
  padding: 32rpx;
  gap: 16rpx;
  flex-direction: column;
}

.title {
  font-size: 36rpx;
  font-weight: 600;
}
</style>
