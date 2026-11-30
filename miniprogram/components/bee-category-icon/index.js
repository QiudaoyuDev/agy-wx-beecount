const { getCategoryMeta } = require("../../utils/icons");
const { hasDuotoneGlyph, getDuotoneDataUri } = require("../../utils/category-svg");
const appearance = require("../../utils/appearance");

const FALLBACK_PATH = "/icons/category/category-other.svg";

function extractPresetKey(str) {
  if (typeof str !== "string" || !str) return "";
  const match = str.match(/\/(category-[^/.]+)\.svg$/);
  return match ? match[1] : str;
}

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
      observer: "syncMeta",
    },
    appearanceStyle: {
      type: String,
      value: "",
    },
    dark: {
      type: null,
      value: null,
      observer: "syncMeta",
    },
  },
  data: {
    resolvedPath: FALLBACK_PATH,
    tileBg: "#F2F4F7",
    tileBorder: "rgba(100, 112, 130, 0.14)",
    isInverted: false,
  },
  lifetimes: {
    attached() {
      this._lastObservedDark = typeof this.data.dark === "boolean" ? this.data.dark : appearance.isDarkMode();
      this._unsubscribeAppearance = appearance.subscribe((val) => {
        if (typeof this.data.dark === "boolean") return;
        const nextDark = Boolean(val && val.darkMode);
        if (nextDark === this._lastObservedDark) return;
        this._lastObservedDark = nextDark;
        this.syncMeta();
      });
      this.syncMeta();
    },
    detached() {
      if (this._unsubscribeAppearance) {
        this._unsubscribeAppearance();
        this._unsubscribeAppearance = null;
      }
    },
  },
  methods: {
    syncMeta() {
      const { icon, src, family, active, dark } = this.data;
      const isDark = typeof dark === "boolean" ? dark : appearance.isDarkMode();
      const meta = getCategoryMeta(icon, family);
      const presetKey = hasDuotoneGlyph(meta.icon)
        ? meta.icon
        : extractPresetKey(src || meta.iconPath);

      const tileBg = active ? meta.color : (isDark ? (meta.darkBg || meta.softBg) : meta.softBg);
      const tileBorder = active ? meta.color : (isDark ? "rgba(255, 255, 255, 0.08)" : meta.softBorder);

      if (hasDuotoneGlyph(presetKey)) {
        const glyphColor = active ? "#FFFFFF" : (isDark ? (meta.darkInk || meta.ink) : meta.ink);
        this.setData({
          resolvedPath: getDuotoneDataUri(presetKey, glyphColor),
          tileBg,
          tileBorder,
          isInverted: false,
        });
        return;
      }

      const path = src || meta.iconPath || FALLBACK_PATH;
      this.setData({
        resolvedPath: path,
        tileBg,
        tileBorder,
        isInverted: !!active || isDark,
      });
    },
  },
});
