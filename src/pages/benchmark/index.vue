<script setup lang="ts">
import { computed, ref } from "vue";

const count = ref(0);
const doubled = computed(() => count.value * 2);

function increment() {
  count.value += 1;
}
</script>

<template>
  <view class="benchmark-page">
    <text>{{ count }}</text>
    <text>{{ doubled }}</text>
    <button @tap="increment">+1</button>
  </view>
</template>

<style>
.benchmark-page {
  display: flex;
  gap: 16rpx;
  flex-direction: column;
}
</style>
