import {
  createAppOptions,
  createComponentOptions,
  createPageOptions,
  onAppError,
  onAppHide,
  onAppLaunch,
  onAppShow,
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
  usePage,
  useApp,
  useRouter,
  useWx,
} from "../src/index.ts";
import { computed, nextTick, onMounted, ref, watch } from "../src/vue.ts";
import * as vueBridge from "../src/vue.ts";
import * as wechatApi from "@wx-vue/wechat";
import { describe, expect, it, vi } from "vite-plus/test";

describe("WeChat page runtime", () => {
  it("keeps WeChat APIs out of the Vue bridge", () => {
    expect("onLoad" in vueBridge).toBe(false);
    expect(wechatApi.onLoad).toBeTypeOf("function");
  });

  it("runs Vue setup, page lifecycles and batched data synchronization", async () => {
    const count = ref(0);
    const doubled = computed(() => count.value * 2);
    const lifecycle: string[] = [];
    const page = createPageOptions(
      {
        setup: () => {
          const query = usePageQuery<{ source?: string }>();
          onMounted(() => lifecycle.push("mounted"));
          onLoad((options) => lifecycle.push(`load:${options.source ?? query.source}`));
          onShow(() => lifecycle.push("show"));
          onHide(() => lifecycle.push("hide"));
          onUnload(() => lifecycle.push("unload"));
          watch(count, (value) => lifecycle.push(`watch:${value}`));

          return {
            count,
            doubled,
            increment: () => {
              count.value += 1;
            },
          };
        },
      },
      {
        bindings: ["count", "doubled"],
        events: [{ id: "e0", handler: "increment" }],
      },
    );
    const setData = vi.fn();
    const instance = { setData };

    expect(page.data).toEqual({ __wxVueReady: false });
    page.onLoad.call(instance, { source: "test" });
    expect(setData).toHaveBeenCalledTimes(1);
    expect(setData).toHaveBeenLastCalledWith({
      count: 0,
      doubled: 0,
      __wxVueReady: true,
    });
    expect(lifecycle).toEqual(["mounted", "load:test"]);

    page.onShow.call(instance);
    page.__e.call(instance, {
      currentTarget: { dataset: { eid: "e0" } },
    });
    await nextTick();
    await Promise.resolve();

    expect(setData).toHaveBeenCalledTimes(2);
    expect(setData).toHaveBeenLastCalledWith({ count: 1, doubled: 2 });
    expect(lifecycle).toEqual(["mounted", "load:test", "show", "watch:1"]);

    page.onHide.call(instance);
    page.onUnload.call(instance);
    expect(lifecycle).toEqual(["mounted", "load:test", "show", "watch:1", "hide", "unload"]);
  });

  it("writes v-model values and isolates multiple instances", async () => {
    const page = createPageOptions(
      {
        setup: () => ({ name: ref("") }),
      },
      {
        bindings: ["name"],
        events: [],
        models: [{ id: "m0", path: "name", modifiers: ["trim"] }],
      },
    );
    const firstSetData = vi.fn();
    const secondSetData = vi.fn();
    const first = { setData: firstSetData };
    const second = { setData: secondSetData };

    page.onLoad.call(first);
    page.onLoad.call(second);
    page.__m.call(first, {
      currentTarget: { dataset: { mid: "m0" } },
      detail: { value: "  Alice  " },
    });
    await Promise.resolve();

    expect(firstSetData).toHaveBeenLastCalledWith({ name: "Alice" });
    expect(secondSetData).toHaveBeenCalledTimes(1);
    expect(secondSetData).toHaveBeenLastCalledWith({ name: "", __wxVueReady: true });
    page.onUnload.call(first);
    page.onUnload.call(second);
  });

  it("synchronizes local component props", async () => {
    const component = createComponentOptions(
      {
        props: { label: { type: String, default: "default" } },
        setup: (props) => ({ props }),
      },
      { bindings: ["props.label"], events: [] },
    );
    const setData = vi.fn();
    const instance = { properties: { label: "first" }, setData };

    expect(component.data).toEqual({ __wxVueReady: false });
    component.lifetimes.attached.call(instance);
    expect(setData).toHaveBeenLastCalledWith({
      "props.label": "first",
      __wxVueReady: true,
    });

    component.properties.label?.observer.call(instance, "second");
    await Promise.resolve();
    expect(setData).toHaveBeenLastCalledWith({ "props.label": "second" });

    component.lifetimes.detached.call(instance);
  });

  it("dispatches component page lifetimes through shared page hooks", () => {
    const activity: unknown[] = [];
    const component = createComponentOptions(
      {
        setup: () => {
          onShow(() => activity.push("show"));
          onHide(() => activity.push("hide"));
          onResize((event) => activity.push(["resize", event.size.windowWidth]));
          return {};
        },
      },
      { bindings: [], events: [] },
    );
    const instance = { setData: vi.fn() };

    component.lifetimes.attached.call(instance);
    component.pageLifetimes.show.call(instance);
    component.pageLifetimes.resize.call(instance, {
      size: { windowWidth: 375, windowHeight: 667 },
    });
    component.pageLifetimes.hide.call(instance);

    expect(activity).toEqual(["show", ["resize", 375], "hide"]);
    component.lifetimes.detached.call(instance);
  });

  it("dispatches dataset, literal, $event and component event payloads", () => {
    const select = vi.fn();
    const change = vi.fn();
    const page = createPageOptions(
      { setup: () => ({ select, change }) },
      {
        bindings: [],
        events: [
          {
            id: "e0",
            handler: "select",
            arguments: [
              { kind: "dataset", key: "ea0" },
              { kind: "literal", value: "fixed" },
              { kind: "event" },
            ],
          },
          { id: "e1", handler: "change", component: true },
        ],
      },
    );
    const instance = { setData: vi.fn() };
    const nativeEvent = {
      currentTarget: { dataset: { eid: "e0", ea0: 7 } },
      detail: { value: "native" },
    };

    page.onLoad.call(instance);
    page.__e.call(instance, nativeEvent);
    page.__e.call(instance, {
      currentTarget: { dataset: { eid: "e1" } },
      detail: 9,
    });

    expect(select).toHaveBeenCalledWith(7, "fixed", nativeEvent);
    expect(change).toHaveBeenCalledWith(9);
    page.onUnload.call(instance);
  });

  it("bridges Vue emits to WeChat triggerEvent", () => {
    const component = createComponentOptions(
      {
        setup: (_props, { emit }) => ({
          fire: () => emit("change", 5),
        }),
      },
      { bindings: [], events: [{ id: "e0", handler: "fire" }] },
    );
    const triggerEvent = vi.fn();
    const instance = { setData: vi.fn(), triggerEvent };

    component.lifetimes.attached.call(instance);
    component.methods.__e.call(instance, {
      currentTarget: { dataset: { eid: "e0" } },
    });

    expect(triggerEvent).toHaveBeenCalledWith("change", 5);
    component.lifetimes.detached.call(instance);
  });

  it("exposes WeChat APIs and extended page lifecycles in setup", () => {
    const stopPullDownRefresh = vi.fn();
    const wxApi = { stopPullDownRefresh };
    (globalThis as { wx?: typeof wxApi }).wx = wxApi;
    const activity: unknown[] = [];
    let injectedPage: unknown;
    const page = createPageOptions(
      {
        setup: () => {
          const wx = useWx();
          injectedPage = usePage();
          onPullDownRefresh(() => {
            (wx.stopPullDownRefresh as () => void)();
            activity.push("refresh");
          });
          onReachBottom(() => activity.push("bottom"));
          onPageScroll((event) => activity.push(event.scrollTop));
          onShareAppMessage(() => ({ title: "Wx Vue" }));
          onReady(() => activity.push("ready"));
          onResize((event) => activity.push(["resize", event.size.windowWidth]));
          onTabItemTap((event) => activity.push(["tab", event.index]));
          onShareTimeline(() => ({ title: "Timeline", query: "source=timeline" }));
          onAddToFavorites((event) => ({
            title: `Favorite ${typeof event.webviewUrl === "string" ? event.webviewUrl : "page"}`,
          }));
          return {};
        },
      },
      { bindings: [], events: [] },
    );
    const instance = { setData: vi.fn() };

    page.onLoad.call(instance);
    page.onPullDownRefresh.call(instance);
    page.onReachBottom.call(instance);
    page.onPageScroll.call(instance, { scrollTop: 120 });
    page.onReady.call(instance);
    page.onResize.call(instance, { size: { windowWidth: 390, windowHeight: 844 } });
    page.onTabItemTap.call(instance, {
      index: "1",
      pagePath: "pages/index/index",
      text: "Home",
    });
    const share = page.onShareAppMessage.call(instance, { from: "menu" });
    const timeline = page.onShareTimeline.call(instance);
    const favorite = page.onAddToFavorites.call(instance, { webviewUrl: "docs" });

    expect(injectedPage).toBe(instance);
    expect(stopPullDownRefresh).toHaveBeenCalledOnce();
    expect(activity).toEqual(["refresh", "bottom", 120, "ready", ["resize", 390], ["tab", "1"]]);
    expect(share).toEqual({ title: "Wx Vue" });
    expect(timeline).toEqual({ title: "Timeline", query: "source=timeline" });
    expect(favorite).toEqual({ title: "Favorite docs" });
    page.onUnload.call(instance);
    delete (globalThis as { wx?: typeof wxApi }).wx;
  });

  it("mounts App.vue once and dispatches WeChat app lifecycles", () => {
    const activity: unknown[] = [];
    let injectedApp: object | undefined;
    const app = createAppOptions({
      setup: () => {
        injectedApp = useApp();
        onAppLaunch((options) => activity.push(["launch", options.scene]));
        onAppShow((options) => activity.push(["show", options.scene]));
        onAppHide(() => activity.push(["hide"]));
        onAppError((error) => activity.push(["error", error]));
        return {};
      },
    });
    const instance = {};

    app.onLaunch.call(instance, { scene: 1001 });
    app.onShow.call(instance, { scene: 1001 });
    app.onHide.call(instance);
    app.onError.call(instance, "boom");

    expect(injectedApp).toBe(instance);
    expect(activity).toEqual([["launch", 1001], ["show", 1001], ["hide"], ["error", "boom"]]);
  });

  it("maps useRouter to native WeChat navigation APIs", () => {
    const navigateTo = vi.fn();
    const redirectTo = vi.fn();
    const reLaunch = vi.fn();
    const switchTab = vi.fn();
    const navigateBack = vi.fn();
    (globalThis as { wx?: object }).wx = {
      navigateTo,
      redirectTo,
      reLaunch,
      switchTab,
      navigateBack,
    };
    let router: ReturnType<typeof useRouter> | undefined;
    const page = createPageOptions(
      {
        setup: () => {
          router = useRouter();
          return {};
        },
      },
      { bindings: [], events: [] },
    );
    const instance = { setData: vi.fn() };

    page.onLoad.call(instance);
    router?.push("/pages/detail/index?id=1");
    router?.replace("/pages/login/index");
    router?.relaunch("/pages/index/index");
    router?.switchTab("/pages/home/index");
    router?.back(2);

    expect(navigateTo).toHaveBeenCalledWith({ url: "/pages/detail/index?id=1" });
    expect(redirectTo).toHaveBeenCalledWith({ url: "/pages/login/index" });
    expect(reLaunch).toHaveBeenCalledWith({ url: "/pages/index/index" });
    expect(switchTab).toHaveBeenCalledWith({ url: "/pages/home/index" });
    expect(navigateBack).toHaveBeenCalledWith({ delta: 2 });
    page.onUnload.call(instance);
    delete (globalThis as { wx?: object }).wx;
  });
});
