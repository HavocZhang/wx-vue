<script setup lang="ts">
import { onAppError, onAppHide, onAppLaunch, onAppShow, useApp } from "@wx-vue/wechat";

interface AppState {
  lifecycle?: string;
  lastError?: string;
}

const app = useApp<AppState>();

onAppLaunch((options) => {
  app.lifecycle = `launch:${String(options.scene ?? "unknown")}`;
});
onAppShow(() => {
  app.lifecycle = "show";
});
onAppHide(() => {
  app.lifecycle = "hide";
});
onAppError((error) => {
  app.lastError = error;
});
</script>

<style>
page {
  background-color: #f8fafc;
}
</style>
