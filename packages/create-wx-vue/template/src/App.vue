<script setup lang="ts">
import { onAppLaunch } from "@wx-vue/wechat";

onAppLaunch((options) => {
  console.info("Mini Program launched", options.scene);
});
</script>

<style>
page {
  background: #f5f7fb;
}
</style>
