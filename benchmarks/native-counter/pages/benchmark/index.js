Page({
  data: { count: 0, doubled: 0 },
  increment() {
    const count = this.data.count + 1;
    this.setData({ count, doubled: count * 2 });
  },
});
