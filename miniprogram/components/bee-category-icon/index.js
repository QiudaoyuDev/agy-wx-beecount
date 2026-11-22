const { getCategoryMeta } = require("../../utils/icons");

Component({
  options: {
    virtualHost: false,
  },
  properties: {
    icon: {
      type: String,
      value: "",
      observer: "syncMeta",
    },
    src: {
      type: String,
      value: "",
      observer: "syncMeta",
    },
    family: {
      type: String,
      value: "",
      observer: "syncMeta",
    },
    size: {
      type: String,
      value: "md",
    },
    active: {
      type: Boolean,
      value: false,
    },
    appearanceStyle: {
      type: String,
      value: "",
    },
  },
  data: {
    resolvedPath: "/icons/category/category-other.svg",
    softBg: "#F5F5F4",
    softBorder: "rgba(87, 83, 78, 0.13)",
  },
  lifetimes: {
    attached() {
      this.syncMeta();
    },
  },
  methods: {
    syncMeta() {
      const { icon, src, family } = this.data;
      const meta = getCategoryMeta(icon, family);
      this.setData({
        resolvedPath: src || meta.iconPath || "/icons/category/category-other.svg",
        softBg: meta.softBg || "#F5F5F4",
        softBorder: meta.softBorder || "rgba(87, 83, 78, 0.13)",
      });
    },
  },
});
