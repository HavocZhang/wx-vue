import { effect, isRef, shallowReactive, stop, type ReactiveEffectRunner } from "@vue/reactivity";
import {
  createRenderer,
  getCurrentInstance,
  inject,
  type App,
  type ComponentInternalInstance,
  type InjectionKey,
  type Plugin,
  type SetupContext,
} from "@vue/runtime-core";

export interface PageEventBinding {
  id: string;
  handler: string;
  arguments?: PageEventArgument[];
  component?: boolean;
}

export type PageEventArgument =
  | { kind: "dataset"; key: string }
  | { kind: "literal"; value: unknown }
  | { kind: "event" };

export interface PageModelBinding {
  id: string;
  path: string;
  modifiers: string[];
}

export interface PageMetadata {
  bindings: string[];
  events: PageEventBinding[];
  models?: PageModelBinding[];
}

export type PageQuery = Record<string, string | undefined>;
export type PageLoadHook = (query: Readonly<PageQuery>) => void;
export type PageLifecycleHook = () => void;
export type PageScrollHook = (event: Readonly<Record<string, unknown>>) => void;
export interface PageResizeEvent {
  size: {
    windowWidth: number;
    windowHeight: number;
  };
}
export interface TabItemTapEvent {
  index: string;
  pagePath: string;
  text: string;
}
export type PageResizeHook = (event: Readonly<PageResizeEvent>) => void;
export type TabItemTapHook = (event: Readonly<TabItemTapEvent>) => void;
export type ShareAppMessageHook = (
  options: Readonly<Record<string, unknown>>,
) => Record<string, unknown> | void;
export type ShareTimelineHook = () => Record<string, unknown> | void;
export type AddToFavoritesHook = (
  options: Readonly<Record<string, unknown>>,
) => Record<string, unknown> | void;
export type AppLaunchOptions = Readonly<Record<string, unknown>>;
export type AppLaunchHook = (options: AppLaunchOptions) => void;
export type AppShowHook = (options: AppLaunchOptions) => void;
export type AppErrorHook = (error: string) => void;

export interface WechatApi {
  [key: string]: unknown;
}

interface VueComponent {
  setup?: (props: Readonly<Record<string, unknown>>, context: SetupContext) => unknown;
  render?: () => unknown;
  props?: string[] | Record<string, unknown>;
  [key: string]: unknown;
}

interface MiniProgramEvent {
  currentTarget?: { dataset?: { eid?: string; mid?: string; [key: string]: unknown } };
  target?: { dataset?: { eid?: string; mid?: string; [key: string]: unknown } };
  detail?: unknown;
}

export interface MiniProgramInstance {
  properties?: Record<string, unknown>;
  setData(data: Record<string, unknown>): void;
  triggerEvent?(name: string, detail?: unknown): void;
}

export interface MiniProgramPageOptions {
  data: Record<string, unknown>;
  onLoad(this: MiniProgramInstance, query?: PageQuery): void;
  onShow(this: MiniProgramInstance): void;
  onReady(this: MiniProgramInstance): void;
  onHide(this: MiniProgramInstance): void;
  onUnload(this: MiniProgramInstance): void;
  onPullDownRefresh(this: MiniProgramInstance): void;
  onReachBottom(this: MiniProgramInstance): void;
  onPageScroll(this: MiniProgramInstance, event: Record<string, unknown>): void;
  onResize(this: MiniProgramInstance, event: PageResizeEvent): void;
  onTabItemTap(this: MiniProgramInstance, event: TabItemTapEvent): void;
  onShareAppMessage(
    this: MiniProgramInstance,
    options: Record<string, unknown>,
  ): Record<string, unknown> | void;
  onShareTimeline(this: MiniProgramInstance): Record<string, unknown> | void;
  onAddToFavorites(
    this: MiniProgramInstance,
    options: Record<string, unknown>,
  ): Record<string, unknown> | void;
  __e(this: MiniProgramInstance, event: MiniProgramEvent): void;
  __m(this: MiniProgramInstance, event: MiniProgramEvent): void;
}

export interface MiniProgramAppOptions {
  onLaunch(this: object, options?: Record<string, unknown>): void;
  onShow(this: object, options?: Record<string, unknown>): void;
  onHide(this: object): void;
  onError(this: object, error: string): void;
}

interface MiniProgramProperty {
  type: unknown;
  value?: unknown;
  observer(this: MiniProgramInstance, value: unknown): void;
}

export interface MiniProgramComponentOptions {
  properties: Record<string, MiniProgramProperty>;
  data: Record<string, unknown>;
  lifetimes: {
    attached(this: MiniProgramInstance): void;
    detached(this: MiniProgramInstance): void;
  };
  pageLifetimes: {
    show(this: MiniProgramInstance): void;
    hide(this: MiniProgramInstance): void;
    resize(this: MiniProgramInstance, event: PageResizeEvent): void;
  };
  methods: {
    __e(this: MiniProgramInstance, event: MiniProgramEvent): void;
    __m(this: MiniProgramInstance, event: MiniProgramEvent): void;
  };
}

interface HostNode {
  parent: HostNode | null;
  children: HostNode[];
  text: string;
}

interface PageHooks {
  load: PageLoadHook[];
  show: PageLifecycleHook[];
  ready: PageLifecycleHook[];
  hide: PageLifecycleHook[];
  unload: PageLifecycleHook[];
  pullDownRefresh: PageLifecycleHook[];
  reachBottom: PageLifecycleHook[];
  pageScroll: PageScrollHook[];
  resize: PageResizeHook[];
  tabItemTap: TabItemTapHook[];
  shareAppMessage: ShareAppMessageHook[];
  shareTimeline: ShareTimelineHook[];
  addToFavorites: AddToFavoritesHook[];
}

interface AppHooks {
  launch: AppLaunchHook[];
  show: AppShowHook[];
  hide: PageLifecycleHook[];
  error: AppErrorHook[];
}

interface RuntimeController {
  destroy(): void;
  dispatchEvent(event: MiniProgramEvent): void;
  dispatchModel(event: MiniProgramEvent): void;
  hide(): void;
  pageScroll(event: Record<string, unknown>): void;
  ready(): void;
  pullDownRefresh(): void;
  reachBottom(): void;
  resize(event: PageResizeEvent): void;
  tabItemTap(event: TabItemTapEvent): void;
  shareAppMessage(options: Record<string, unknown>): Record<string, unknown> | void;
  shareTimeline(): Record<string, unknown> | void;
  addToFavorites(options: Record<string, unknown>): Record<string, unknown> | void;
  show(): void;
  updateProp(name: string, value: unknown): void;
}

type PageRegistrar = (options: MiniProgramPageOptions) => void;
type ComponentRegistrar = (options: MiniProgramComponentOptions) => void;
type AppRegistrar = (options: MiniProgramAppOptions) => void;

const PAGE_QUERY_KEY: InjectionKey<Readonly<PageQuery>> = Symbol("wx-vue-page-query");
const WX_API_KEY: InjectionKey<WechatApi> = Symbol("wx-vue-api");
const MINI_PROGRAM_INSTANCE_KEY: InjectionKey<object> = Symbol("wx-vue-mini-program-instance");
const READY_DATA_KEY = "__wxVueReady";
const pageHooks = new WeakMap<ComponentInternalInstance, PageHooks>();
const appHooks = new WeakMap<ComponentInternalInstance, AppHooks>();

const renderer = createRenderer<HostNode, HostNode>({
  patchProp: () => {},
  insert(child, parent, anchor) {
    child.parent = parent;
    const anchorIndex = anchor ? parent.children.indexOf(anchor) : -1;
    if (anchorIndex === -1) {
      parent.children.push(child);
    } else {
      parent.children.splice(anchorIndex, 0, child);
    }
  },
  remove(child) {
    const parent = child.parent;
    if (!parent) return;
    const index = parent.children.indexOf(child);
    if (index !== -1) parent.children.splice(index, 1);
    child.parent = null;
  },
  createElement: () => createHostNode(),
  createText: (text) => createHostNode(text),
  createComment: (text) => createHostNode(text),
  setText(node, text) {
    node.text = text;
  },
  setElementText(node, text) {
    node.text = text;
    node.children = [];
  },
  parentNode: (node) => node.parent,
  nextSibling(node) {
    const parent = node.parent;
    if (!parent) return null;
    return parent.children[parent.children.indexOf(node) + 1] ?? null;
  },
});

function createHostNode(text = ""): HostNode {
  return { parent: null, children: [], text };
}

function getPageHooks(): PageHooks {
  const instance = getCurrentInstance();
  if (!instance) {
    throw new Error("Page lifecycle hooks must be registered during setup()");
  }

  let hooks = pageHooks.get(instance);
  if (!hooks) {
    hooks = {
      load: [],
      show: [],
      ready: [],
      hide: [],
      unload: [],
      pullDownRefresh: [],
      reachBottom: [],
      pageScroll: [],
      resize: [],
      tabItemTap: [],
      shareAppMessage: [],
      shareTimeline: [],
      addToFavorites: [],
    };
    pageHooks.set(instance, hooks);
  }
  return hooks;
}

function getAppHooks(): AppHooks {
  const instance = getCurrentInstance();
  if (!instance) {
    throw new Error("App lifecycle hooks must be registered during setup()");
  }

  let hooks = appHooks.get(instance);
  if (!hooks) {
    hooks = { launch: [], show: [], hide: [], error: [] };
    appHooks.set(instance, hooks);
  }
  return hooks;
}

export function onAppLaunch(hook: AppLaunchHook): void {
  getAppHooks().launch.push(hook);
}

export function onAppShow(hook: AppShowHook): void {
  getAppHooks().show.push(hook);
}

export function onAppHide(hook: PageLifecycleHook): void {
  getAppHooks().hide.push(hook);
}

export function onAppError(hook: AppErrorHook): void {
  getAppHooks().error.push(hook);
}

export function onLoad(hook: PageLoadHook): void {
  getPageHooks().load.push(hook);
}

export function onShow(hook: PageLifecycleHook): void {
  getPageHooks().show.push(hook);
}

export function onReady(hook: PageLifecycleHook): void {
  getPageHooks().ready.push(hook);
}

export function onHide(hook: PageLifecycleHook): void {
  getPageHooks().hide.push(hook);
}

export function onUnload(hook: PageLifecycleHook): void {
  getPageHooks().unload.push(hook);
}

export function onPullDownRefresh(hook: PageLifecycleHook): void {
  getPageHooks().pullDownRefresh.push(hook);
}

export function onReachBottom(hook: PageLifecycleHook): void {
  getPageHooks().reachBottom.push(hook);
}

export function onPageScroll(hook: PageScrollHook): void {
  getPageHooks().pageScroll.push(hook);
}

export function onResize(hook: PageResizeHook): void {
  getPageHooks().resize.push(hook);
}

export function onTabItemTap(hook: TabItemTapHook): void {
  getPageHooks().tabItemTap.push(hook);
}

export function onShareAppMessage(hook: ShareAppMessageHook): void {
  getPageHooks().shareAppMessage.push(hook);
}

export function onShareTimeline(hook: ShareTimelineHook): void {
  getPageHooks().shareTimeline.push(hook);
}

export function onAddToFavorites(hook: AddToFavoritesHook): void {
  getPageHooks().addToFavorites.push(hook);
}

export function usePageQuery<T extends PageQuery = PageQuery>(): Readonly<T> {
  return inject(PAGE_QUERY_KEY, {}) as Readonly<T>;
}

export function useWx<T extends WechatApi = WechatApi>(): T {
  const api = inject(WX_API_KEY, undefined);
  if (!api) throw new Error("The WeChat wx global is not available");
  return api as T;
}

export function usePage<T extends MiniProgramInstance = MiniProgramInstance>(): T {
  const instance = inject(MINI_PROGRAM_INSTANCE_KEY, undefined);
  if (!instance) throw new Error("The WeChat page/component instance is not available");
  return instance as T;
}

export function useApp<T extends object = Record<string, unknown>>(): T {
  const instance = inject(MINI_PROGRAM_INSTANCE_KEY, undefined);
  if (!instance) throw new Error("The WeChat app instance is not available");
  return instance as T;
}

export interface WechatRouter {
  push(url: string): void;
  replace(url: string): void;
  relaunch(url: string): void;
  switchTab(url: string): void;
  back(delta?: number): void;
}

function callWechatApi(api: WechatApi, name: string, options: Record<string, unknown>): void {
  const method = api[name];
  if (typeof method !== "function") throw new Error(`wx.${name} is not available`);
  method.call(api, options);
}

export function useRouter(): WechatRouter {
  const api = useWx();
  return {
    push: (url) => callWechatApi(api, "navigateTo", { url }),
    replace: (url) => callWechatApi(api, "redirectTo", { url }),
    relaunch: (url) => callWechatApi(api, "reLaunch", { url }),
    switchTab: (url) => callWechatApi(api, "switchTab", { url }),
    back: (delta = 1) => callWechatApi(api, "navigateBack", { delta }),
  };
}

function resolvePath(
  context: Record<string, unknown>,
  path: string,
): { owner: unknown; value: unknown } {
  let owner: unknown = context;
  let value: unknown = context;

  for (const segment of path.split(".")) {
    if (typeof value !== "object" || value === null) {
      return { owner: undefined, value: undefined };
    }
    owner = value;
    value = (value as Record<string, unknown>)[segment];
    if (isRef(value)) value = value.value;
  }

  return { owner, value };
}

function readPath(context: Record<string, unknown>, path: string): unknown {
  return resolvePath(context, path).value;
}

function writePath(context: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split(".");
  const key = segments.pop();
  if (!key) return;

  let owner: Record<string, unknown> = context;
  for (const segment of segments) {
    let child = owner[segment];
    if (isRef(child)) child = child.value;
    if (typeof child !== "object" || child === null) {
      throw new TypeError(`Cannot assign v-model path ${path}`);
    }
    owner = child as Record<string, unknown>;
  }

  const current = owner[key];
  if (isRef(current)) {
    current.value = value;
  } else {
    owner[key] = value;
  }
}

function applyModelModifiers(value: unknown, modifiers: readonly string[]): unknown {
  let result = value;
  if (modifiers.includes("trim") && typeof result === "string") {
    result = result.trim();
  }
  if (modifiers.includes("number") && typeof result === "string" && result !== "") {
    const number = Number(result);
    if (!Number.isNaN(number)) result = number;
  }
  return result;
}

function mountRuntime(
  component: VueComponent,
  metadata: PageMetadata,
  plugins: readonly Plugin[],
  miniProgramInstance: MiniProgramInstance,
  query: PageQuery,
  initialProps: Record<string, unknown> = {},
): RuntimeController {
  let app: App<HostNode> | undefined;
  let componentInstance: ComponentInternalInstance | undefined;
  let context: Record<string, unknown> = {};
  let effects: ReactiveEffectRunner[] = [];
  let active = true;
  let pendingData: Record<string, unknown> = {};
  let flushQueued = false;
  const props = shallowReactive({ ...initialProps }) as Record<string, unknown>;
  const handlers = new Map(metadata.events.map((event) => [event.id, event]));
  const models = new Map((metadata.models ?? []).map((model) => [model.id, model]));

  function flushData(): void {
    flushQueued = false;
    if (!active || Object.keys(pendingData).length === 0) return;
    const data = pendingData;
    pendingData = {};
    miniProgramInstance.setData(data);
  }

  function scheduleData(path: string, value: unknown): void {
    pendingData[path] = value;
    if (flushQueued) return;
    flushQueued = true;
    queueMicrotask(flushData);
  }

  function invokeLifecycle(
    name: "load" | "show" | "ready" | "hide" | "unload" | "pullDownRefresh" | "reachBottom",
    hookQuery?: Readonly<PageQuery>,
  ): void {
    if (!componentInstance) return;
    const hooks = pageHooks.get(componentInstance)?.[name] ?? [];
    for (const hook of hooks) {
      if (name === "load") {
        (hook as PageLoadHook)(hookQuery ?? {});
      } else {
        (hook as PageLifecycleHook)();
      }
    }
  }

  function invokePageScroll(event: Record<string, unknown>): void {
    if (!componentInstance) return;
    for (const hook of pageHooks.get(componentInstance)?.pageScroll ?? []) hook(event);
  }

  function invokeResize(event: PageResizeEvent): void {
    if (!componentInstance) return;
    for (const hook of pageHooks.get(componentInstance)?.resize ?? []) hook(event);
  }

  function invokeTabItemTap(event: TabItemTapEvent): void {
    if (!componentInstance) return;
    for (const hook of pageHooks.get(componentInstance)?.tabItemTap ?? []) hook(event);
  }

  function invokeShareAppMessage(options: Record<string, unknown>): Record<string, unknown> | void {
    if (!componentInstance) return;
    let result: Record<string, unknown> | undefined;
    for (const hook of pageHooks.get(componentInstance)?.shareAppMessage ?? []) {
      result = hook(options) ?? result;
    }
    return result;
  }

  function invokeShareTimeline(): Record<string, unknown> | void {
    if (!componentInstance) return;
    let result: Record<string, unknown> | undefined;
    for (const hook of pageHooks.get(componentInstance)?.shareTimeline ?? []) {
      result = hook() ?? result;
    }
    return result;
  }

  function invokeAddToFavorites(options: Record<string, unknown>): Record<string, unknown> | void {
    if (!componentInstance) return;
    let result: Record<string, unknown> | undefined;
    for (const hook of pageHooks.get(componentInstance)?.addToFavorites ?? []) {
      result = hook(options) ?? result;
    }
    return result;
  }

  const originalSetup = component.setup;
  const wrappedComponent: VueComponent = {
    ...component,
    props: undefined,
    setup(_rendererProps, setupContext) {
      componentInstance = getCurrentInstance() ?? undefined;
      const bridgedSetupContext = {
        ...setupContext,
        emit(event: string, ...arguments_: unknown[]) {
          if (!miniProgramInstance.triggerEvent) {
            throw new Error(`Cannot emit ${event} outside a WeChat component`);
          }
          const detail = arguments_.length <= 1 ? arguments_[0] : arguments_;
          miniProgramInstance.triggerEvent(event, detail);
        },
      } as SetupContext;
      const result = originalSetup?.(props, bridgedSetupContext) ?? {};
      if (
        typeof result === "object" &&
        result !== null &&
        "then" in result &&
        typeof result.then === "function"
      ) {
        throw new Error("Async setup() is not supported yet");
      }
      context =
        typeof result === "object" && result !== null ? (result as Record<string, unknown>) : {};
      return result;
    },
    render: component.render ?? (() => null),
  };

  app = renderer.createApp(wrappedComponent);
  for (const plugin of plugins) app.use(plugin);
  app.provide(PAGE_QUERY_KEY, query);
  app.provide(MINI_PROGRAM_INSTANCE_KEY, miniProgramInstance);
  const wxApi = (globalThis as { wx?: WechatApi }).wx;
  if (wxApi) app.provide(WX_API_KEY, wxApi);
  app.mount(createHostNode());
  invokeLifecycle("load", query);

  effects = metadata.bindings.map((binding) =>
    effect(() => {
      scheduleData(binding, readPath(context, binding));
    }),
  );
  pendingData[READY_DATA_KEY] = true;
  flushData();

  return {
    show: () => invokeLifecycle("show"),
    ready: () => invokeLifecycle("ready"),
    hide: () => invokeLifecycle("hide"),
    pullDownRefresh: () => invokeLifecycle("pullDownRefresh"),
    reachBottom: () => invokeLifecycle("reachBottom"),
    pageScroll: invokePageScroll,
    resize: invokeResize,
    tabItemTap: invokeTabItemTap,
    shareAppMessage: invokeShareAppMessage,
    shareTimeline: invokeShareTimeline,
    addToFavorites: invokeAddToFavorites,
    updateProp(name, value) {
      props[name] = value;
    },
    dispatchEvent(event) {
      const eventId = event.currentTarget?.dataset?.eid ?? event.target?.dataset?.eid;
      if (!eventId) return;
      const binding = handlers.get(eventId);
      if (!binding) return;

      const { owner, value: handler } = resolvePath(context, binding.handler);
      if (typeof handler !== "function") {
        throw new TypeError(`Event handler ${binding.handler} is not a function`);
      }
      const dataset = event.currentTarget?.dataset ?? event.target?.dataset;
      const arguments_ = (binding.arguments ?? []).map((argument) => {
        switch (argument.kind) {
          case "dataset":
            return dataset?.[argument.key];
          case "literal":
            return argument.value;
          case "event":
            return binding.component ? event.detail : event;
        }
      });
      if (arguments_.length > 0) {
        handler.call(owner, ...arguments_);
      } else {
        handler.call(owner, binding.component ? event.detail : event);
      }
    },
    dispatchModel(event) {
      const modelId = event.currentTarget?.dataset?.mid ?? event.target?.dataset?.mid;
      if (!modelId) return;
      const model = models.get(modelId);
      if (!model) return;
      const detail = event.detail;
      const value =
        typeof detail === "object" && detail !== null && "value" in detail
          ? (detail as { value?: unknown }).value
          : undefined;
      writePath(context, model.path, applyModelModifiers(value, model.modifiers));
    },
    destroy() {
      invokeLifecycle("unload");
      active = false;
      pendingData = {};
      for (const runner of effects) stop(runner);
      effects = [];
      app?.unmount();
      app = undefined;
      componentInstance = undefined;
      context = {};
    },
  };
}

interface AppRuntimeController {
  destroy(): void;
  error(error: string): void;
  hide(): void;
  show(options: AppLaunchOptions): void;
}

function mountAppRuntime(
  component: VueComponent,
  plugins: readonly Plugin[],
  appInstance: object,
  launchOptions: AppLaunchOptions,
): AppRuntimeController {
  let app: App<HostNode> | undefined;
  let componentInstance: ComponentInternalInstance | undefined;
  const originalSetup = component.setup;
  const wrappedComponent: VueComponent = {
    ...component,
    setup(props, setupContext) {
      componentInstance = getCurrentInstance() ?? undefined;
      const result = originalSetup?.(props, setupContext) ?? {};
      if (
        typeof result === "object" &&
        result !== null &&
        "then" in result &&
        typeof result.then === "function"
      ) {
        throw new Error("Async setup() is not supported yet");
      }
      return result;
    },
    render: component.render ?? (() => null),
  };

  app = renderer.createApp(wrappedComponent);
  for (const plugin of plugins) app.use(plugin);
  app.provide(MINI_PROGRAM_INSTANCE_KEY, appInstance);
  const wxApi = (globalThis as { wx?: WechatApi }).wx;
  if (wxApi) app.provide(WX_API_KEY, wxApi);
  app.mount(createHostNode());

  for (const hook of componentInstance ? (appHooks.get(componentInstance)?.launch ?? []) : []) {
    hook(launchOptions);
  }

  return {
    show(options) {
      if (!componentInstance) return;
      for (const hook of appHooks.get(componentInstance)?.show ?? []) hook(options);
    },
    hide() {
      if (!componentInstance) return;
      for (const hook of appHooks.get(componentInstance)?.hide ?? []) hook();
    },
    error(error) {
      if (!componentInstance) return;
      for (const hook of appHooks.get(componentInstance)?.error ?? []) hook(error);
    },
    destroy() {
      app?.unmount();
      app = undefined;
      componentInstance = undefined;
    },
  };
}

export function createAppOptions(
  component: VueComponent,
  plugins: readonly Plugin[] = [],
): MiniProgramAppOptions {
  let controller: AppRuntimeController | undefined;

  return {
    onLaunch(options = {}) {
      controller?.destroy();
      controller = mountAppRuntime(component, plugins, this, options);
    },
    onShow(options = {}) {
      controller?.show(options);
    },
    onHide() {
      controller?.hide();
    },
    onError(error) {
      controller?.error(error);
    },
  };
}

export function createPageOptions(
  component: VueComponent,
  metadata: PageMetadata,
  plugins: readonly Plugin[] = [],
): MiniProgramPageOptions {
  const instances = new WeakMap<MiniProgramInstance, RuntimeController>();

  return {
    data: { [READY_DATA_KEY]: false },
    onLoad(query = {}) {
      instances.get(this)?.destroy();
      instances.set(this, mountRuntime(component, metadata, plugins, this, query));
    },
    onShow() {
      instances.get(this)?.show();
    },
    onReady() {
      instances.get(this)?.ready();
    },
    onHide() {
      instances.get(this)?.hide();
    },
    onUnload() {
      instances.get(this)?.destroy();
      instances.delete(this);
    },
    onPullDownRefresh() {
      instances.get(this)?.pullDownRefresh();
    },
    onReachBottom() {
      instances.get(this)?.reachBottom();
    },
    onPageScroll(event) {
      instances.get(this)?.pageScroll(event);
    },
    onResize(event) {
      instances.get(this)?.resize(event);
    },
    onTabItemTap(event) {
      instances.get(this)?.tabItemTap(event);
    },
    onShareAppMessage(options) {
      return instances.get(this)?.shareAppMessage(options);
    },
    onShareTimeline() {
      return instances.get(this)?.shareTimeline();
    },
    onAddToFavorites(options) {
      return instances.get(this)?.addToFavorites(options);
    },
    __e(event) {
      instances.get(this)?.dispatchEvent(event);
    },
    __m(event) {
      instances.get(this)?.dispatchModel(event);
    },
  };
}

function vuePropType(definition: unknown): unknown {
  if (typeof definition === "function") return definition;
  if (typeof definition !== "object" || definition === null) return null;
  const type = (definition as { type?: unknown }).type;
  return Array.isArray(type) ? null : (type ?? null);
}

function vuePropDefault(definition: unknown): unknown {
  if (typeof definition !== "object" || definition === null || !("default" in definition)) {
    return undefined;
  }
  const value = (definition as { default: unknown }).default;
  return typeof value === "function" ? (value as () => unknown)() : value;
}

export function createComponentOptions(
  component: VueComponent,
  metadata: PageMetadata,
  plugins: readonly Plugin[] = [],
): MiniProgramComponentOptions {
  const instances = new WeakMap<MiniProgramInstance, RuntimeController>();
  const propertyEntries = Array.isArray(component.props)
    ? component.props.map((name) => [name, null] as const)
    : Object.entries(component.props ?? {});
  const properties = Object.fromEntries(
    propertyEntries.map(([name, definition]) => {
      const value = vuePropDefault(definition);
      const property: MiniProgramProperty = {
        type: vuePropType(definition),
        observer(this: MiniProgramInstance, nextValue: unknown) {
          instances.get(this)?.updateProp(name, nextValue);
        },
      };
      if (value !== undefined) property.value = value;
      return [name, property];
    }),
  );

  return {
    properties,
    data: { [READY_DATA_KEY]: false },
    lifetimes: {
      attached() {
        instances.get(this)?.destroy();
        instances.set(
          this,
          mountRuntime(component, metadata, plugins, this, {}, this.properties ?? {}),
        );
      },
      detached() {
        instances.get(this)?.destroy();
        instances.delete(this);
      },
    },
    pageLifetimes: {
      show() {
        instances.get(this)?.show();
      },
      hide() {
        instances.get(this)?.hide();
      },
      resize(event) {
        instances.get(this)?.resize(event);
      },
    },
    methods: {
      __e(event) {
        instances.get(this)?.dispatchEvent(event);
      },
      __m(event) {
        instances.get(this)?.dispatchModel(event);
      },
    },
  };
}

export function registerPage(
  component: VueComponent,
  metadata: PageMetadata,
  plugins: readonly Plugin[] = [],
): void {
  const registrar = (globalThis as { Page?: PageRegistrar }).Page;
  if (typeof registrar !== "function") {
    throw new Error("The WeChat Page global is not available");
  }
  registrar(createPageOptions(component, metadata, plugins));
}

export function registerApp(component: VueComponent, plugins: readonly Plugin[] = []): void {
  const registrar = (globalThis as { App?: AppRegistrar }).App;
  if (typeof registrar !== "function") {
    throw new Error("The WeChat App global is not available");
  }
  registrar(createAppOptions(component, plugins));
}

export function registerComponent(
  component: VueComponent,
  metadata: PageMetadata,
  plugins: readonly Plugin[] = [],
): void {
  const registrar = (globalThis as { Component?: ComponentRegistrar }).Component;
  if (typeof registrar !== "function") {
    throw new Error("The WeChat Component global is not available");
  }
  registrar(createComponentOptions(component, metadata, plugins));
}
