<script setup lang="ts">
import { useRouter } from "@wx-vue/wechat";

const router = useRouter();
</script>

<template>
  <view class="package-page">
    <image class="mark" src="/assets/wx-vue-mark.svg" />
    <text class="title">普通分包页面</text>
    <text>本页由 src/packages/demo 自动发现并编译。</text>
    <button @tap="router.back()">返回</button>
  </view>
</template>

<style>
.package-page {
  display: flex;
  padding: 48rpx;
  gap: 24rpx;
  flex-direction: column;
}

.mark {
  width: 128rpx;
  height: 128rpx;
}

.title {
  font-size: 36rpx;
  font-weight: 600;
}
</style>
