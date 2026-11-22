// BeeCount (蜜记账本) Category Icon & Cross-Screen Design Data
// Shared across the interactive review hub and individual direction previews.

window.BEE_DESIGN_DATA = (function () {
  // 6 curated fintech color families (replacing 36 uncoordinated raw rainbow hexes)
  const PALETTE_FAMILIES = [
    {
      id: "amber",
      name: "食饮暖珀",
      desc: "餐饮 · 零食 · 宠物",
      ink: "#C25E00",
      mid: "#F59E0B",
      softBg: "#FFF4E5",
      softBorder: "rgba(217, 119, 6, 0.14)",
      pebbleTop: "#F59E0B",
      pebbleBot: "#D97706",
      signal: "#EA580C",
    },
    {
      id: "coral",
      name: "消费绯红",
      desc: "购物 · 服饰 · 医疗 · 礼金",
      ink: "#BE123C",
      mid: "#F43F5E",
      softBg: "#FFF0F3",
      softBorder: "rgba(225, 29, 72, 0.13)",
      pebbleTop: "#F43F5E",
      pebbleBot: "#E11D48",
      signal: "#E11D48",
    },
    {
      id: "azure",
      name: "出行蔚蓝",
      desc: "交通 · 旅行 · 理财",
      ink: "#1D4ED8",
      mid: "#3B82F6",
      softBg: "#EFF6FF",
      softBorder: "rgba(37, 99, 235, 0.13)",
      pebbleTop: "#3B82F6",
      pebbleBot: "#2563EB",
      signal: "#2563EB",
    },
    {
      id: "emerald",
      name: "生鲜松青",
      desc: "蔬菜 · 水果 · 工资 · 兼职",
      ink: "#047857",
      mid: "#10B981",
      softBg: "#ECFDF5",
      softBorder: "rgba(5, 150, 105, 0.13)",
      pebbleTop: "#10B981",
      pebbleBot: "#059669",
      signal: "#059669",
    },
    {
      id: "indigo",
      name: "文娱暮靛",
      desc: "娱乐 · 数码 · 学习",
      ink: "#6D28D9",
      mid: "#8B5CF6",
      softBg: "#F5F3FF",
      softBorder: "rgba(124, 58, 237, 0.13)",
      pebbleTop: "#8B5CF6",
      pebbleBot: "#7C3AED",
      signal: "#7C3AED",
    },
    {
      id: "stone",
      name: "居家暖岩",
      desc: "住房 · 日用 · 其他",
      ink: "#44403C",
      mid: "#78716C",
      softBg: "#F5F5F4",
      softBorder: "rgba(87, 83, 78, 0.13)",
      pebbleTop: "#78716C",
      pebbleBot: "#57534E",
      signal: "#57534E",
    },
  ];

  const FAMILY_MAP = {};
  PALETTE_FAMILIES.forEach((f) => {
    FAMILY_MAP[f.id] = f;
  });

  // 18 core categories (14 expense + 4 income) with authentic legacy colors & hand-crafted SVGs for all 4 modes
  const CATEGORIES = [
    {
      id: "food",
      name: "餐饮",
      type: "expense",
      family: "amber",
      legacyColor: "#FF7D00",
      // Authentic current monochrome 1.8px Lucide stroke
      legacySvg: `<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>`,
      // Direction A: Duotone Ceramic (2-layer: soft fill + crisp geometry)
      duotoneSvg: (c) => `
        <path d="M4.5 11.5h15a7.5 7.5 0 0 1-15 0Z" fill="${c.mid}" opacity="0.28"/>
        <path d="M4 11.5h16" stroke="${c.ink}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M5 11.5a7 7 0 0 0 14 0" fill="none" stroke="${c.ink}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M9 19.5h6" stroke="${c.ink}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M9.5 4.5c0 1.2-.8 1.8-.8 3M14.5 4.5c0 1.2-.8 1.8-.8 3" stroke="${c.mid}" stroke-width="1.7" stroke-linecap="round"/>
      `,
      // Direction B: Swiss Ledger (graphite ink + single intentional signal accent)
      swissSvg: (c) => `
        <path d="M6.2 12h11.6a5.8 5.8 0 0 1-11.6 0Z" fill="${c.signal}" opacity="0.22"/>
        <path d="M4 11.5h16M5.2 11.5a6.8 6.8 0 0 0 13.6 0M9 19.5h6" fill="none" stroke="#18181B" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="12" cy="7" r="1.6" fill="${c.signal}"/>
      `,
      // Direction C: Solid White Silhouette on Pebble
      pebbleSvg: () => `
        <path d="M3.5 11.5h17a.8.8 0 0 1 .8.8A8.5 8.5 0 0 1 12.8 20h-1.6a8.5 8.5 0 0 1-8.5-7.7.8.8 0 0 1 .8-.8Z" fill="#FFFFFF"/>
        <rect x="8.5" y="4" width="2" height="5" rx="1" fill="#FFFFFF" opacity="0.72"/>
        <rect x="13.5" y="4" width="2" height="5" rx="1" fill="#FFFFFF" opacity="0.72"/>
      `,
    },
    {
      id: "shopping",
      name: "购物",
      type: "expense",
      family: "coral",
      legacyColor: "#EF4444",
      legacySvg: `<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.1 6h17.8"/><path d="M3.4 5.5A2 2 0 0 0 3 6.7V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.7a2 2 0 0 0-.4-1.2l-2-2.7A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8Z"/>`,
      duotoneSvg: (c) => `
        <rect x="4.5" y="7.5" width="15" height="12.5" rx="3.2" fill="${c.mid}" opacity="0.24" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M8.5 7.5V6.2a3.5 3.5 0 0 1 7 0v1.3" fill="none" stroke="${c.ink}" stroke-width="1.75" stroke-linecap="round"/>
        <path d="M9.5 11.5a2.5 2.5 0 0 0 5 0" fill="none" stroke="${c.mid}" stroke-width="1.8" stroke-linecap="round"/>
      `,
      swissSvg: (c) => `
        <rect x="4.5" y="7.5" width="15" height="12.5" rx="2.8" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M8.5 7.5V6.2a3.5 3.5 0 0 1 7 0v1.3" fill="none" stroke="#18181B" stroke-width="1.75" stroke-linecap="round"/>
        <rect x="9" y="11.5" width="6" height="2.4" rx="1.2" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <path d="M8.5 7.5V6.2a3.5 3.5 0 0 1 7 0v1.3" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.82"/>
        <path fill-rule="evenodd" clip-rule="evenodd" d="M6.8 7.5h10.4A2.8 2.8 0 0 1 20 10.3v7.2a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7.2a2.8 2.8 0 0 1 2.8-2.8Zm2.7 3.8a1 1 0 0 0-1 1 3.5 3.5 0 0 0 7 0 1 1 0 1 0-2 0 1.5 1.5 0 0 1-3 0 1 1 0 0 0-1-1Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "transport",
      name: "交通",
      type: "expense",
      family: "azure",
      legacyColor: "#3B82F6",
      legacySvg: `<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>`,
      duotoneSvg: (c) => `
        <rect x="5" y="4.5" width="14" height="13.5" rx="3.2" fill="${c.mid}" opacity="0.22" stroke="${c.ink}" stroke-width="1.75"/>
        <rect x="7.5" y="7" width="9" height="4.5" rx="1.2" fill="${c.mid}" opacity="0.45"/>
        <circle cx="8.5" cy="15" r="1.2" fill="${c.ink}"/>
        <circle cx="15.5" cy="15" r="1.2" fill="${c.ink}"/>
        <path d="M7.5 18v2M16.5 18v2" stroke="${c.ink}" stroke-width="1.8" stroke-linecap="round"/>
      `,
      swissSvg: (c) => `
        <rect x="7.5" y="7" width="9" height="4.2" rx="1" fill="${c.signal}" opacity="0.28"/>
        <rect x="5" y="4.5" width="14" height="13.5" rx="3" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M5 12h14M7.5 18v2M16.5 18v2" stroke="#18181B" stroke-width="1.75" stroke-linecap="round"/>
        <circle cx="8.5" cy="15" r="1.15" fill="${c.signal}"/>
        <circle cx="15.5" cy="15" r="1.15" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M7.8 4h8.4A3.3 3.3 0 0 1 19.5 7.3v8.2a2.5 2.5 0 0 1-2.5 2.5h-.5v1.5a1 1 0 1 1-2 0V18h-5v1.5a1 1 0 1 1-2 0V18H7a2.5 2.5 0 0 1-2.5-2.5V7.3A3.3 3.3 0 0 1 7.8 4Zm-.8 3.2v4.3h10V7.2a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1Zm1.5 8.3a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5Zm7 0a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "daily",
      name: "日用",
      type: "expense",
      family: "stone",
      legacyColor: "#FA8C16",
      legacySvg: `<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>`,
      duotoneSvg: (c) => `
        <path d="M7 9.5h10v9a2.5 2.5 0 0 1-2.5 2.5h-5A2.5 2.5 0 0 1 7 18.5v-9Z" fill="${c.mid}" opacity="0.24" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M9.5 9.5V6.5h5v3" fill="none" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M12 6.5V4h3.5" fill="none" stroke="${c.ink}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M10 14.5h4" stroke="${c.mid}" stroke-width="1.8" stroke-linecap="round"/>
      `,
      swissSvg: (c) => `
        <rect x="7" y="9.5" width="10" height="11" rx="2.2" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M10 9.5V6.5h4v3M12 6.5V4h3.5" fill="none" stroke="#18181B" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="9.5" y="13.5" width="5" height="3" rx="1" fill="${c.signal}" opacity="0.7"/>
      `,
      pebbleSvg: () => `
        <path d="M10 4h5.5a1 1 0 1 1 0 2H13v2h1.5a1 1 0 0 1 1 1v.5H8.5V9a1 1 0 0 1 1-1H11V6h-1a1 1 0 1 1 0-2Z" fill="#FFFFFF" opacity="0.78"/>
        <rect x="6.8" y="10" width="10.4" height="10.5" rx="2.6" fill="#FFFFFF"/>
      `,
    },
    {
      id: "vegetable",
      name: "蔬菜",
      type: "expense",
      family: "emerald",
      legacyColor: "#22C55E",
      legacySvg: `<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>`,
      duotoneSvg: (c) => `
        <path d="M19.5 4.5C12.5 4.5 6.5 8 6.5 14.5a5 5 0 0 0 5 5c6.5 0 8-6 8-15Z" fill="${c.mid}" opacity="0.28" stroke="${c.ink}" stroke-width="1.75" stroke-linejoin="round"/>
        <path d="M5 20l9.5-9.5" stroke="${c.ink}" stroke-width="1.75" stroke-linecap="round"/>
        <path d="M11.5 13.5v-3.5M14.5 10.5H11" stroke="${c.mid}" stroke-width="1.6" stroke-linecap="round"/>
      `,
      swissSvg: (c) => `
        <path d="M18.8 5.2C12.5 5.4 7.2 8.6 7.2 14.2a4.6 4.6 0 0 0 4.6 4.6c5.6 0 7-5.3 7-13.6Z" fill="${c.signal}" opacity="0.2"/>
        <path d="M19.2 4.8C12.2 4.8 6.8 8.2 6.8 14.5a4.8 4.8 0 0 0 4.8 4.8c6.3 0 7.6-5.8 7.6-14.5Z" fill="none" stroke="#18181B" stroke-width="1.75" stroke-linejoin="round"/>
        <path d="M5 20l9-9" stroke="#18181B" stroke-width="1.75" stroke-linecap="round"/>
        <circle cx="15" cy="9.5" r="1.4" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <path d="M19.5 4c-7.2 0-13 3.7-13 10.5 0 1.4.4 2.7 1.1 3.7L14.3 11.5a1 1 0 1 1 1.4 1.4L9 19.6c.8.3 1.7.4 2.6.4 6.7 0 8.4-6.3 8.4-15.2a.8.8 0 0 0-.5-.8Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "fruit",
      name: "水果",
      type: "expense",
      family: "emerald",
      legacyColor: "#F97316",
      legacySvg: `<path d="M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-3.2 1.44-5 1.44S9.22 5 7 5a4.91 4.91 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z"/><path d="M10 2c1 .5 2 2 2 5"/>`,
      duotoneSvg: (c) => `
        <path d="M12 8.2c-2.2-1.5-6.2-.5-6.5 3.6-.3 4.3 2.7 8.2 5.2 8.2 1 0 1.3-.4 1.3-.4s.3.4 1.3.4c2.5 0 5.5-3.9 5.2-8.2-.3-4.1-4.3-5.1-6.5-3.6Z" fill="${c.mid}" opacity="0.26" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M12 8V5c0-1 .8-2 2.2-2.2" fill="none" stroke="${c.ink}" stroke-width="1.75" stroke-linecap="round"/>
        <ellipse cx="15.2" cy="5.2" rx="2.2" ry="1.2" transform="rotate(-24 15.2 5.2)" fill="${c.mid}"/>
      `,
      swissSvg: (c) => `
        <path d="M12 8.2c-2.2-1.5-6.2-.5-6.5 3.6-.3 4.3 2.7 8.2 5.2 8.2 1 0 1.3-.4 1.3-.4s.3.4 1.3.4c2.5 0 5.5-3.9 5.2-8.2-.3-4.1-4.3-5.1-6.5-3.6Z" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M12 8V4.8" stroke="#18181B" stroke-width="1.75" stroke-linecap="round"/>
        <ellipse cx="15" cy="5.2" rx="2.5" ry="1.3" transform="rotate(-22 15 5.2)" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <path d="M12 8.2c-2.3-1.5-6.5-.5-6.8 3.8-.3 4.5 2.8 8.5 5.4 8.5.9 0 1.4-.4 1.4-.4s.5.4 1.4.4c2.6 0 5.7-4 5.4-8.5-.3-4.3-4.5-5.3-6.8-3.8Z" fill="#FFFFFF"/>
        <path d="M12.5 6.8C13 4.3 15 3.2 17 3.5c-.2 2-1.8 3.3-4.5 3.3Z" fill="#FFFFFF" opacity="0.78"/>
      `,
    },
    {
      id: "snack",
      name: "零食",
      type: "expense",
      family: "amber",
      legacyColor: "#F59E0B",
      legacySvg: `<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>`,
      duotoneSvg: (c) => `
        <path d="M5 9.5h11v6.2a4.3 4.3 0 0 1-4.3 4.3H9.3A4.3 4.3 0 0 1 5 15.7V9.5Z" fill="${c.mid}" opacity="0.28" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M16 11h1.6a2.4 2.4 0 0 1 0 4.8H16" fill="none" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M8.5 4.5v2M12.5 4.5v2" stroke="${c.mid}" stroke-width="1.8" stroke-linecap="round"/>
      `,
      swissSvg: (c) => `
        <path d="M5.5 13h10v2.5a4 4 0 0 1-4 4H9.5a4 4 0 0 1-4-4V13Z" fill="${c.signal}" opacity="0.25"/>
        <path d="M5 9.5h11v6.2a4.3 4.3 0 0 1-4.3 4.3H9.3A4.3 4.3 0 0 1 5 15.7V9.5ZM16 11h1.6a2.4 2.4 0 0 1 0 4.8H16" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M8.5 4.5v2M12.5 4.5v2" stroke="${c.signal}" stroke-width="1.8" stroke-linecap="round"/>
      `,
      pebbleSvg: () => `
        <path d="M4.8 9.2h11.4v6.5A4.8 4.8 0 0 1 11.4 20.5H9.6a4.8 4.8 0 0 1-4.8-4.8V9.2Z" fill="#FFFFFF"/>
        <path d="M16.2 11h1.5a2.3 2.3 0 0 1 0 4.6h-1.5" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.82"/>
        <path d="M8.5 4.5v2.2M12.5 4.5v2.2" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.72"/>
      `,
    },
    {
      id: "entertainment",
      name: "娱乐",
      type: "expense",
      family: "indigo",
      legacyColor: "#8B5CF6",
      legacySvg: `<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/>`,
      duotoneSvg: (c) => `
        <rect x="3.5" y="7" width="17" height="10.5" rx="5.2" fill="${c.mid}" opacity="0.24" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M7.5 12.2h3.6M9.3 10.4v3.6" stroke="${c.ink}" stroke-width="1.75" stroke-linecap="round"/>
        <circle cx="15" cy="11.2" r="1.2" fill="${c.mid}"/>
        <circle cx="17" cy="13.4" r="1.2" fill="${c.ink}"/>
      `,
      swissSvg: (c) => `
        <rect x="3.5" y="7" width="17" height="10.5" rx="5.2" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M7.5 12.2h3.6M9.3 10.4v3.6" stroke="#18181B" stroke-width="1.75" stroke-linecap="round"/>
        <circle cx="15" cy="11.2" r="1.35" fill="${c.signal}"/>
        <circle cx="17" cy="13.4" r="1.35" fill="#18181B"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M8.7 6.8h6.6a5.4 5.4 0 1 1 0 10.8H8.7a5.4 5.4 0 1 1 0-10.8Zm.6 2.6a.9.9 0 0 0-.9.9v1h-1a.9.9 0 1 0 0 1.8h1v1a.9.9 0 1 0 1.8 0v-1h1a.9.9 0 1 0 0-1.8h-1v-1a.9.9 0 0 0-.9-.9Zm5.5 2.4a1.15 1.15 0 1 0 0-2.3 1.15 1.15 0 0 0 0 2.3Zm2 2.4a1.15 1.15 0 1 0 0-2.3 1.15 1.15 0 0 0 0 2.3Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "clothes",
      name: "服饰",
      type: "expense",
      family: "coral",
      legacyColor: "#EC4899",
      legacySvg: `<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>`,
      duotoneSvg: (c) => `
        <path d="M8.5 4.5 4 7l1.8 3.8 2.2-1v9.7h8V9.8l2.2 1L20 7l-4.5-2.5a3.5 3.5 0 0 1-7 0Z" fill="${c.mid}" opacity="0.24" stroke="${c.ink}" stroke-width="1.75" stroke-linejoin="round"/>
        <path d="M9.5 4.8a2.5 2.5 0 0 0 5 0" fill="none" stroke="${c.mid}" stroke-width="1.8"/>
      `,
      swissSvg: (c) => `
        <path d="M8.5 4.5 4 7l1.8 3.8 2.2-1v9.7h8V9.8l2.2 1L20 7l-4.5-2.5a3.5 3.5 0 0 1-7 0Z" fill="none" stroke="#18181B" stroke-width="1.75" stroke-linejoin="round"/>
        <path d="M9.5 11.5h5v2.2h-5z" fill="${c.signal}" rx="1"/>
      `,
      pebbleSvg: () => `
        <path d="M8.6 4.2a3.4 3.4 0 0 0 6.8 0L20.2 6.8a1 1 0 0 1 .4 1.3l-1.5 3a1 1 0 0 1-1.3.4L16.5 11v8.2a1.3 1.3 0 0 1-1.3 1.3H8.8a1.3 1.3 0 0 1-1.3-1.3V11l-1.3.5a1 1 0 0 1-1.3-.4l-1.5-3a1 1 0 0 1 .4-1.3l4.8-2.6Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "house",
      name: "住房",
      type: "expense",
      family: "stone",
      legacyColor: "#EA580C",
      legacySvg: `<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`,
      duotoneSvg: (c) => `
        <path d="M4.5 10.5 12 4.5l7.5 6v8.2a1.3 1.3 0 0 1-1.3 1.3H5.8a1.3 1.3 0 0 1-1.3-1.3v-8.2Z" fill="${c.mid}" opacity="0.22" stroke="${c.ink}" stroke-width="1.75" stroke-linejoin="round"/>
        <rect x="9.8" y="13.5" width="4.4" height="6.5" rx="1" fill="${c.mid}" opacity="0.55" stroke="${c.ink}" stroke-width="1.5"/>
      `,
      swissSvg: (c) => `
        <path d="M4.5 10.5 12 4.5l7.5 6v8.2a1.3 1.3 0 0 1-1.3 1.3H5.8a1.3 1.3 0 0 1-1.3-1.3v-8.2Z" fill="none" stroke="#18181B" stroke-width="1.75" stroke-linejoin="round"/>
        <rect x="9.8" y="13.5" width="4.4" height="6.5" rx="0.8" fill="${c.signal}" opacity="0.78"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M11.3 4.1a1.1 1.1 0 0 1 1.4 0l7.4 6a1 1 0 0 1 .4.8v7.8a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8v-7.8a1 1 0 0 1 .4-.8l7.4-6ZM9.8 13.5v7h4.4v-7a1 1 0 0 0-1-1h-2.4a1 1 0 0 0-1 1Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "medical",
      name: "医疗",
      type: "expense",
      family: "coral",
      legacyColor: "#EF4444",
      legacySvg: `<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>`,
      duotoneSvg: (c) => `
        <rect x="4" y="6.5" width="16" height="13" rx="3.2" fill="${c.mid}" opacity="0.22" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M9 6.5V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2v1.3" fill="none" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M12 10v6M9 13h6" stroke="${c.mid}" stroke-width="2.2" stroke-linecap="round"/>
      `,
      swissSvg: (c) => `
        <rect x="4" y="6.5" width="16" height="13" rx="3" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M9 6.5V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2v1.3" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M12 10v6M9 13h6" stroke="${c.signal}" stroke-width="2.2" stroke-linecap="round"/>
      `,
      pebbleSvg: () => `
        <path d="M9 6.5V5.3A1.3 1.3 0 0 1 10.3 4h3.4A1.3 1.3 0 0 1 15 5.3v1.2" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.8"/>
        <path fill-rule="evenodd" clip-rule="evenodd" d="M6.8 6.5h10.4A2.8 2.8 0 0 1 20 9.3v7.4a2.8 2.8 0 0 1-2.8 2.8H6.8A2.8 2.8 0 0 1 4 16.7V9.3a2.8 2.8 0 0 1 2.8-2.8Zm5.2 3.2a1 1 0 0 0-1 1V12H9.7a1 1 0 1 0 0 2H11v1.3a1 1 0 1 0 2 0V14h1.3a1 1 0 1 0 0-2H13v-1.3a1 1 0 0 0-1-1Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "pet",
      name: "宠物",
      type: "expense",
      family: "amber",
      legacyColor: "#D97706",
      legacySvg: `<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>`,
      duotoneSvg: (c) => `
        <circle cx="7.5" cy="9" r="1.8" fill="${c.mid}" opacity="0.65"/>
        <circle cx="12" cy="6.8" r="1.9" fill="${c.mid}" opacity="0.65"/>
        <circle cx="16.5" cy="9" r="1.8" fill="${c.mid}" opacity="0.65"/>
        <path d="M12 11.5c-2.8 0-5.2 2.2-5.2 4.6 0 1.6 1.2 2.9 2.7 2.9 1 0 1.7-.4 2.5-.4s1.5.4 2.5.4c1.5 0 2.7-1.3 2.7-2.9 0-2.4-2.4-4.6-5.2-4.6Z" fill="${c.mid}" opacity="0.28" stroke="${c.ink}" stroke-width="1.75"/>
      `,
      swissSvg: (c) => `
        <circle cx="7.5" cy="9" r="1.6" fill="${c.signal}"/>
        <circle cx="12" cy="6.8" r="1.7" fill="${c.signal}"/>
        <circle cx="16.5" cy="9" r="1.6" fill="${c.signal}"/>
        <path d="M12 11.5c-2.8 0-5.2 2.2-5.2 4.6 0 1.6 1.2 2.9 2.7 2.9 1 0 1.7-.4 2.5-.4s1.5.4 2.5.4c1.5 0 2.7-1.3 2.7-2.9 0-2.4-2.4-4.6-5.2-4.6Z" fill="none" stroke="#18181B" stroke-width="1.75"/>
      `,
      pebbleSvg: () => `
        <circle cx="7.2" cy="9.2" r="2" fill="#FFFFFF" opacity="0.85"/>
        <circle cx="12" cy="6.8" r="2.1" fill="#FFFFFF" opacity="0.85"/>
        <circle cx="16.8" cy="9.2" r="2" fill="#FFFFFF" opacity="0.85"/>
        <path d="M12 11.4c-3 0-5.4 2.3-5.4 4.8 0 1.7 1.3 3 2.8 3 1 0 1.8-.4 2.6-.4s1.6.4 2.6.4c1.5 0 2.8-1.3 2.8-3 0-2.5-2.4-4.8-5.4-4.8Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "flight",
      name: "旅行",
      type: "expense",
      family: "azure",
      legacyColor: "#0EA5E9",
      legacySvg: `<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>`,
      duotoneSvg: (c) => `
        <circle cx="12" cy="12" r="7.8" fill="${c.mid}" opacity="0.18" stroke="${c.ink}" stroke-width="1.7"/>
        <path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3 5.3-2.3Z" fill="${c.mid}" opacity="0.6" stroke="${c.ink}" stroke-width="1.5" stroke-linejoin="round"/>
      `,
      swissSvg: (c) => `
        <circle cx="12" cy="12" r="8" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3 5.3-2.3Z" fill="${c.signal}" opacity="0.88"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4Zm4 4.2-2.4 5.6L8 16l2.4-5.6L16 8Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "other",
      name: "其他",
      type: "expense",
      family: "stone",
      legacyColor: "#6B7280",
      legacySvg: `<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>`,
      duotoneSvg: (c) => `
        <rect x="4.5" y="4.5" width="6.2" height="6.2" rx="1.8" fill="${c.mid}" opacity="0.3" stroke="${c.ink}" stroke-width="1.7"/>
        <rect x="13.3" y="4.5" width="6.2" height="6.2" rx="1.8" fill="${c.mid}" opacity="0.16" stroke="${c.ink}" stroke-width="1.7"/>
        <rect x="4.5" y="13.3" width="6.2" height="6.2" rx="1.8" fill="${c.mid}" opacity="0.16" stroke="${c.ink}" stroke-width="1.7"/>
        <circle cx="16.4" cy="16.4" r="3.1" fill="${c.mid}" opacity="0.55" stroke="${c.ink}" stroke-width="1.7"/>
      `,
      swissSvg: (c) => `
        <rect x="4.5" y="4.5" width="6.2" height="6.2" rx="1.6" fill="none" stroke="#18181B" stroke-width="1.7"/>
        <rect x="13.3" y="4.5" width="6.2" height="6.2" rx="1.6" fill="none" stroke="#18181B" stroke-width="1.7"/>
        <rect x="4.5" y="13.3" width="6.2" height="6.2" rx="1.6" fill="none" stroke="#18181B" stroke-width="1.7"/>
        <circle cx="16.4" cy="16.4" r="3" fill="${c.signal}" opacity="0.8"/>
      `,
      pebbleSvg: () => `
        <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="2" fill="#FFFFFF"/>
        <rect x="13" y="4.5" width="6.5" height="6.5" rx="2" fill="#FFFFFF" opacity="0.72"/>
        <rect x="4.5" y="13" width="6.5" height="6.5" rx="2" fill="#FFFFFF" opacity="0.72"/>
        <circle cx="16.2" cy="16.2" r="3.3" fill="#FFFFFF"/>
      `,
    },
    // INCOME CATEGORIES
    {
      id: "salary",
      name: "工资",
      type: "income",
      family: "emerald",
      legacyColor: "#22C55E",
      legacySvg: `<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>`,
      duotoneSvg: (c) => `
        <rect x="3.5" y="6" width="17" height="12" rx="2.8" fill="${c.mid}" opacity="0.24" stroke="${c.ink}" stroke-width="1.75"/>
        <circle cx="12" cy="12" r="2.6" fill="${c.mid}" opacity="0.6" stroke="${c.ink}" stroke-width="1.6"/>
        <circle cx="7" cy="12" r="0.9" fill="${c.ink}"/>
        <circle cx="17" cy="12" r="0.9" fill="${c.ink}"/>
      `,
      swissSvg: (c) => `
        <rect x="3.5" y="6" width="17" height="12" rx="2.6" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <circle cx="12" cy="12" r="2.8" fill="${c.signal}"/>
        <path d="M7 10.5v3M17 10.5v3" stroke="#18181B" stroke-width="1.6" stroke-linecap="round"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M5.8 5.8h12.4A2.5 2.5 0 0 1 20.7 8.3v7.4a2.5 2.5 0 0 1-2.5 2.5H5.8a2.5 2.5 0 0 1-2.5-2.5V8.3a2.5 2.5 0 0 1 2.5-2.5ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "investment",
      name: "理财",
      type: "income",
      family: "azure",
      legacyColor: "#3B82F6",
      legacySvg: `<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>`,
      duotoneSvg: (c) => `
        <path d="M4.5 18.5V14l4.5-3.5 4 2.5 6.5-6.5v12H4.5Z" fill="${c.mid}" opacity="0.22"/>
        <path d="M4.5 16l4.5-4.5 4 2.8 6.5-7.3" fill="none" stroke="${c.ink}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M15.5 7h4v4" fill="none" stroke="${c.mid}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
      `,
      swissSvg: (c) => `
        <path d="M4.5 16.5l4.5-4.5 4 2.8 6.5-7.3" fill="none" stroke="#18181B" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M15.5 7.5h4v4" fill="none" stroke="#18181B" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="19.5" cy="7.5" r="2.2" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <rect x="4.5" y="13.5" width="3.5" height="6" rx="1.2" fill="#FFFFFF" opacity="0.72"/>
        <rect x="10.2" y="10" width="3.5" height="9.5" rx="1.2" fill="#FFFFFF" opacity="0.88"/>
        <rect x="16" y="5.5" width="3.5" height="14" rx="1.2" fill="#FFFFFF"/>
      `,
    },
    {
      id: "parttime",
      name: "兼职",
      type: "income",
      family: "emerald",
      legacyColor: "#14B8A6",
      legacySvg: `<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`,
      duotoneSvg: (c) => `
        <circle cx="12" cy="12" r="8" fill="${c.mid}" opacity="0.22" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M12 8v4.2l3 1.8" fill="none" stroke="${c.ink}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="12" cy="12" r="1.3" fill="${c.mid}"/>
      `,
      swissSvg: (c) => `
        <circle cx="12" cy="12" r="8" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M12 8v4l2.8 1.8" fill="none" stroke="#18181B" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="12" cy="12" r="1.8" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4Zm1 4.2a1 1 0 1 0-2 0v4.3c0 .3.2.7.5.9l2.7 1.7a1 1 0 1 0 1-1.7L13 11.8V8Z" fill="#FFFFFF"/>
      `,
    },
    {
      id: "giftmoney",
      name: "礼金",
      type: "income",
      family: "coral",
      legacyColor: "#DC2626",
      legacySvg: `<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>`,
      duotoneSvg: (c) => `
        <rect x="5" y="4" width="14" height="16" rx="2.8" fill="${c.mid}" opacity="0.24" stroke="${c.ink}" stroke-width="1.75"/>
        <path d="M5 9c2.2 2.2 4.6 3.2 7 3.2s4.8-1 7-3.2" fill="none" stroke="${c.ink}" stroke-width="1.7"/>
        <circle cx="12" cy="12" r="2.2" fill="${c.mid}"/>
      `,
      swissSvg: (c) => `
        <rect x="5" y="4" width="14" height="16" rx="2.6" fill="none" stroke="#18181B" stroke-width="1.75"/>
        <path d="M5 9.2c2.2 2 4.6 3 7 3s4.8-1 7-3" fill="none" stroke="#18181B" stroke-width="1.65"/>
        <circle cx="12" cy="12" r="2.2" fill="${c.signal}"/>
      `,
      pebbleSvg: () => `
        <path fill-rule="evenodd" clip-rule="evenodd" d="M7.5 4h9A2.5 2.5 0 0 1 19 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5v-11A2.5 2.5 0 0 1 7.5 4Zm-.8 5.2c1.8 1.5 3.6 2.3 5.3 2.3s3.5-.8 5.3-2.3a.8.8 0 0 0-1-1.2c-1.5 1.2-2.9 1.8-4.3 1.8s-2.8-.6-4.3-1.8a.8.8 0 0 0-1 1.2Zm5.3 4.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z" fill="#FFFFFF"/>
      `,
    },
  ];

  const CAT_MAP = {};
  CATEGORIES.forEach((cat) => {
    CAT_MAP[cat.id] = cat;
  });

  // Realistic BeeCount transaction sample data
  const SAMPLE_RECORDS = [
    {
      date: "11月22日",
      weekday: "星期日",
      tag: "今天",
      dayExpense: "184.50",
      dayIncome: "",
      items: [
        { id: "r1", catId: "food", account: "微信零钱", time: "12:18", note: "蓝蛙午餐 · 家庭聚餐", amount: "-128.00", type: "expense" },
        { id: "r2", catId: "snack", account: "招行信用卡", time: "10:05", note: "瑞幸生椰拿铁两杯", amount: "-34.50", type: "expense" },
        { id: "r3", catId: "transport", account: "交通联合卡", time: "08:42", note: "地铁 2 号线往返", amount: "-22.00", type: "expense" },
      ],
    },
    {
      date: "11月21日",
      weekday: "星期六",
      tag: "昨天",
      dayExpense: "412.80",
      dayIncome: "18,500.00",
      items: [
        { id: "r4", catId: "salary", account: "招行储蓄卡", time: "17:30", note: "11月薪资到账", amount: "+18,500.00", type: "income" },
        { id: "r5", catId: "shopping", account: "支付宝花呗", time: "15:10", note: "盒马鲜生日用品补货", amount: "-268.80", type: "expense" },
        { id: "r6", catId: "pet", account: "微信零钱", time: "11:20", note: "猫砂与冻干零食", amount: "-144.00", type: "expense" },
      ],
    },
  ];

  // Realistic analytics breakdown
  const ANALYTICS_DATA = [
    { catId: "food", count: 24, amount: "1,420.50", percent: "34.2%", rate: 34.2 },
    { catId: "house", count: 2, amount: "1,180.00", percent: "28.4%", rate: 28.4 },
    { catId: "shopping", count: 8, amount: "684.20", percent: "16.5%", rate: 16.5 },
    { catId: "transport", count: 19, amount: "346.00", percent: "8.3%", rate: 8.3 },
    { catId: "pet", count: 3, amount: "298.00", percent: "7.2%", rate: 7.2 },
    { catId: "entertainment", count: 4, amount: "224.00", percent: "5.4%", rate: 5.4 },
  ];

  /**
   * Renders a category badge HTML string for any direction ('legacy' | 'a' | 'b' | 'c')
   * @param {string} catId
   * @param {string} mode 'legacy' | 'a' | 'b' | 'c'
   * @param {object} opts { size: 'sm'|'md'|'lg', active?: boolean, context?: string }
   */
  function renderBadge(catId, mode, opts = {}) {
    const cat = CAT_MAP[catId] || CATEGORIES[0];
    const fam = FAMILY_MAP[cat.family];
    const size = opts.size || "md"; // sm: 36px, md: 40px, lg: 48px
    const active = !!opts.active;

    const dims = {
      sm: { box: 34, icon: 18, rad: 10 },
      md: { box: 38, icon: 20, rad: 12 },
      lg: { box: 48, icon: 24, rad: 16 },
    }[size];

    if (mode === "legacy") {
      // Exact reproduction of current codebase inconsistency
      const isGrid = opts.context === "grid";
      const bg = isGrid
        ? active
          ? "var(--demo-primary, #F8C91C)"
          : "#F3F4F5"
        : `${cat.legacyColor}18`;
      const rad = isGrid ? (opts.context === "manage" ? 12 : 22) : opts.context === "stats" ? 10 : 12;
      const extra =
        isGrid && active
          ? `box-shadow:0 4px 12px rgba(250,203,22,0.45);transform:scale(1.06);`
          : "";
      return `
        <div class="cat-badge-box" style="width:${dims.box}px;height:${dims.box}px;border-radius:${rad}px;background:${bg};${extra}">
          <svg width="${dims.icon}" height="${dims.icon}" viewBox="0 0 24 24" fill="none" stroke="#262829" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            ${cat.legacySvg}
          </svg>
        </div>
      `;
    }

    if (mode === "a") {
      // Direction A: Duotone Ceramic Badge
      const activeStyle = active
        ? `box-shadow:0 0 0 2px #FFFFFF, 0 0 0 4px var(--demo-primary, #F8C91C);`
        : `box-shadow:inset 0 1px 0 rgba(255,255,255,0.85);`;
      return `
        <div class="cat-badge-box" style="width:${dims.box}px;height:${dims.box}px;border-radius:${dims.rad}px;background:${fam.softBg};border:1px solid ${fam.softBorder};${activeStyle}">
          <svg width="${dims.icon}" height="${dims.icon}" viewBox="0 0 24 24" fill="none">
            ${cat.duotoneSvg(fam)}
          </svg>
        </div>
      `;
    }

    if (mode === "b") {
      // Direction B: Swiss Ledger · Monoline Ink + Signal
      if (active) {
        return `
          <div class="cat-badge-box" style="width:${dims.box}px;height:${dims.box}px;border-radius:${dims.rad}px;background:#18181B;border:1px solid #18181B;">
            <svg width="${dims.icon}" height="${dims.icon}" viewBox="0 0 24 24" fill="none">
              ${cat.swissSvg({ signal: "var(--demo-primary, #F8C91C)" }).replace(/#18181B/g, "#FFFFFF")}
            </svg>
          </div>
        `;
      }
      return `
        <div class="cat-badge-box" style="width:${dims.box}px;height:${dims.box}px;border-radius:${dims.rad}px;background:#F7F7F8;border:1px solid rgba(24,24,27,0.08);">
          <svg width="${dims.icon}" height="${dims.icon}" viewBox="0 0 24 24" fill="none">
            ${cat.swissSvg(fam)}
          </svg>
        </div>
      `;
    }

    if (mode === "c") {
      // Direction C: Solid Pebble · Warm Tactile
      const pebbleRad = size === "lg" ? 17 : size === "md" ? 13 : 11;
      const activeStyle = active
        ? `box-shadow:0 0 0 2px #FFFFFF, 0 0 0 4px var(--demo-primary, #F8C91C);`
        : `box-shadow:inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 6px rgba(17,24,39,0.08);`;
      return `
        <div class="cat-badge-box" style="width:${dims.box}px;height:${dims.box}px;border-radius:${pebbleRad}px;background:linear-gradient(180deg, ${fam.pebbleTop} 0%, ${fam.pebbleBot} 100%);${activeStyle}">
          <svg width="${dims.icon}" height="${dims.icon}" viewBox="0 0 24 24" fill="none">
            ${cat.pebbleSvg()}
          </svg>
        </div>
      `;
    }
    return "";
  }

  function getChartColor(catId, mode) {
    const cat = CAT_MAP[catId] || CATEGORIES[0];
    const fam = FAMILY_MAP[cat.family];
    if (mode === "legacy") return cat.legacyColor;
    if (mode === "b") return fam.signal;
    if (mode === "c") return fam.pebbleBot;
    return fam.mid;
  }

  return {
    PALETTE_FAMILIES,
    FAMILY_MAP,
    CATEGORIES,
    CAT_MAP,
    SAMPLE_RECORDS,
    ANALYTICS_DATA,
    renderBadge,
    getChartColor,
  };
})();
