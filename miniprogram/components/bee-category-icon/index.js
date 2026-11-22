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
    pebbleBg: "linear-gradient(180deg, #78716C 0%, #57534E 100%)",
    isLegacyLine: false,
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
      const path = src || meta.iconPath || "/icons/category/category-other.svg";
      const isLegacyLine = !/\/category-[^/]+\.svg$/.test(path);
      this.setData({
        resolvedPath: path,
        pebbleBg: meta.pebbleBg || "linear-gradient(180deg, #78716C 0%, #57534E 100%)",
        isLegacyLine,
      });
    },
  },
});
