const { getCategoryMeta } = require("../../utils/icons");
const { hasDuotoneGlyph, getDuotoneDataUri } = require("../../utils/category-svg");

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
  },
  data: {
    resolvedPath: FALLBACK_PATH,
    tileBg: "#F2F4F7",
    tileBorder: "rgba(100, 112, 130, 0.14)",
    isInverted: false,
  },
  lifetimes: {
    attached() {
      this.syncMeta();
    },
  },
  methods: {
    syncMeta() {
      const { icon, src, family, active } = this.data;
      const meta = getCategoryMeta(icon, family);
      const presetKey = hasDuotoneGlyph(meta.icon)
        ? meta.icon
        : extractPresetKey(src || meta.iconPath);

      if (hasDuotoneGlyph(presetKey)) {
        const glyphColor = active ? "#FFFFFF" : meta.ink;
        this.setData({
          resolvedPath: getDuotoneDataUri(presetKey, glyphColor),
          tileBg: active ? meta.color : meta.softBg,
          tileBorder: active ? meta.color : meta.softBorder,
          isInverted: false,
        });
        return;
      }

      const path = src || meta.iconPath || FALLBACK_PATH;
      this.setData({
        resolvedPath: path,
        tileBg: active ? meta.color : meta.softBg,
        tileBorder: active ? meta.color : meta.softBorder,
        isInverted: !!active,
      });
    },
  },
});
