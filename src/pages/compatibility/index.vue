<script setup lang="ts">
import { computed, ref } from "vue";

interface ScrollEvent {
  detail?: { scrollTop?: number };
}

interface ValueEvent<T> {
  detail?: { value?: T };
}

const visible = ref(true);
const scrollTop = ref(0);
const activeSlide = ref(0);
const enabled = ref(false);
const pickerIndex = ref(0);
const choices = ["Rust", "Vue", "WeChat"];
const slides = [
  { id: 1, title: "scroll-view" },
  { id: 2, title: "swiper" },
  { id: 3, title: "form controls" },
];
const lastAction = ref("ready");
const selectedChoice = computed(() => choices[pickerIndex.value]);
const status = computed(
  () => `${lastAction.value}:${selectedChoice.value}:${enabled.value ? "on" : "off"}`,
);

function toggleVisible() {
  visible.value = !visible.value;
}

function handleScroll(event: ScrollEvent) {
  scrollTop.value = event.detail?.scrollTop ?? 0;
}

function handleCapturedTouch() {
  lastAction.value = "captured";
}

function handleSlide(event: ValueEvent<number>) {
  activeSlide.value = event.detail?.value ?? 0;
}

function handleSwitch(event: ValueEvent<boolean>) {
  enabled.value = event.detail?.value ?? false;
}

function handlePicker(event: ValueEvent<string | number>) {
  const value = Number(event.detail?.value ?? 0);
  pickerIndex.value = Number.isNaN(value) ? 0 : value;
}

function handleSubmit() {
  lastAction.value = "submitted";
}
</script>

<template>
  <view class="compatibility-page">
    <text class="title">微信原生组件兼容性</text>
    <text class="compatibility-note">scoped + @import + asset URL</text>
    <view :class="$style.moduleCard">
      <text :class="{ [$style.moduleActive]: visible }">CSS Modules</text>
    </view>
    <text>{{ status }}</text>
    <button @tap="toggleVisible">切换 scroll-view</button>

    <scroll-view
      v-show="visible"
      class="native-scroll"
      scroll-y
      :scroll-top="scrollTop"
      :data-state="status"
      @scroll="handleScroll"
      @touchstart.capture.stop="handleCapturedTouch"
    >
      <view>scrollTop: {{ scrollTop }}</view>
    </scroll-view>

    <swiper circular :current="activeSlide" @change="handleSlide">
      <swiper-item v-for="item in slides" :key="item.id">
        <text>{{ item.title }}</text>
      </swiper-item>
    </swiper>

    <form @submit="handleSubmit">
      <label>
        <text>启用：</text>
        <switch :checked="enabled" @change="handleSwitch"></switch>
      </label>
      <picker :range="choices" :value="pickerIndex" @change="handlePicker">
        <view>当前选择：{{ selectedChoice }}</view>
      </picker>
      <button form-type="submit">提交</button>
    </form>

    <navigator url="/pages/index/index">返回首页</navigator>
  </view>
</template>

<style scoped>
@import "../../styles/compatibility.css";

.compatibility-page {
  display: flex;
  padding: 32rpx;
  gap: 24rpx;
  flex-direction: column;
  background-image: url("../../assets/compatibility-grid.svg");
}

.title {
  font-size: 36rpx;
  font-weight: 600;
}

.native-scroll,
swiper {
  height: 180rpx;
  border: 2rpx solid #cbd5e1;
}
</style>

<style module>
.moduleCard {
  padding: 16rpx;
  border: 2rpx dashed #94a3b8;
}

.moduleActive {
  color: #16a34a;
  font-weight: 600;
}
</style>
