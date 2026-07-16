<script setup lang="ts">
const props = defineProps<{
  label: string;
}>();
</script>

<template>
  <text class="status-badge">{{ props.label }}</text>
</template>

<style>
.status-badge {
  padding: 8rpx 16rpx;
  border-radius: 999rpx;
  background: #c7d2fe;
  font-size: 24rpx;
}
</style>
