const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

const ledgersPath = require.resolve('../miniprogram/pkg-ledger/ledgers/ledgers.js');

function createLedgersInstance(appOverrides = {}, cloudImpl = async () => ({})) {
  const previous = {
    getApp: global.getApp,
    Page: global.Page,
    wx: global.wx,
  };
  const calls = {
    navigations: [],
    toasts: [],
  };
  const app = {
    globalData: {
      openid: 'user-owner',
      currentLedger: { _id: 'ledger 1', name: '家庭' },
      ...appOverrides.globalData,
    },
    whenLoginReady() {},
    setCurrentLedger(ledger) {
      this.globalData.currentLedger = ledger;
    },
    ...appOverrides,
  };
  let definition;
  global.getApp = () => app;
  global.Page = (def) => {
    definition = def;
  };
  global.wx = {
    navigateTo: ({ url }) => calls.navigations.push(url),
    showToast: ({ title }) => calls.toasts.push(title),
    getSystemInfoSync: () => ({ theme: 'light' }),
    setNavigationBarColor() {},
  };

  const originalLoad = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === ledgersPath && request === '../../utils/cloud') {
      return { callCloud: cloudImpl };
    }
    return originalLoad.apply(this, arguments);
  };
  delete require.cache[ledgersPath];
  try {
    require(ledgersPath);
  } finally {
    Module._load = originalLoad;
  }

  const instance = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) {
      Object.assign(this.data, patch);
    },
  };

  return {
    instance,
    app,
    calls,
    restore() {
      for (const [k, v] of Object.entries(previous)) {
        if (v === undefined) delete global[k];
        else global[k] = v;
      }
      delete require.cache[ledgersPath];
    },
  };
}

test('账本协作入口：加入直达加入页；当前为所有者直达邀请页', (t) => {
  const { instance, calls, restore } = createLedgersInstance();
  t.after(restore);

  instance.setData({
    ledgers: [{ _id: 'ledger 1', name: '家庭', role: 'owner', isShared: true }],
  });

  instance.onJoinLedger();
  instance.onInviteMembers();
  assert.deepEqual(calls.navigations, [
    '/pages/share/invite?tab=join',
    '/pages/share/invite?ledgerId=ledger%201&ledgerName=%E5%AE%B6%E5%BA%AD',
  ]);
  assert.equal(instance.data.showInvitePicker, false);

  // 未就绪时给出提示
  instance.setData({ ledgers: [] });
  instance.onInviteMembers();
  assert.equal(calls.toasts.at(-1), '账本信息未就绪，请稍后重试');
});

test('账本协作入口：当前为非所有者时弹出名下自建账本选择，且拦截非所有者选中', (t) => {
  const { instance, calls, restore } = createLedgersInstance({
    globalData: { currentLedger: { _id: 'l-member', name: '合租分摊' } },
  });
  t.after(restore);

  instance.setData({
    ledgers: [
      { _id: 'l-member', name: '合租分摊', role: 'member', roleTag: '成员', isShared: true },
      { _id: 'l-own-1', name: '日常账本', role: 'owner', isShared: false },
      { _id: 'l-own-2', name: '旅行基金', role: 'owner', isShared: true },
    ],
  });

  instance.onInviteMembers();
  assert.equal(calls.navigations.length, 0);
  assert.equal(instance.data.showInvitePicker, true);
  assert.equal(instance.data.invitePickerTitle, '选择要发起邀请的账本');
  assert.deepEqual(
    instance.data.invitePickerItems.map((item) => item.id),
    ['l-own-1', 'l-own-2'],
    '仅列出用户拥有所有者权限的自建账本'
  );

  // 异常传入非所有者账本 ID 时不跳转并提示
  instance.onSelectInviteLedger({ detail: { id: 'l-member' } });
  assert.equal(instance.data.showInvitePicker, false);
  assert.equal(calls.navigations.length, 0);
  assert.equal(calls.toasts.at(-1), '仅账本所有者可发起邀请');

  // 重新打开并选择自建账本
  instance.onInviteMembers();
  instance.onSelectInviteLedger({ detail: { id: 'l-own-2' } });
  assert.equal(instance.data.showInvitePicker, false);
  assert.equal(
    calls.navigations.at(-1),
    '/pages/share/invite?ledgerId=l-own-2&ledgerName=%E6%97%85%E8%A1%8C%E5%9F%BA%E9%87%91'
  );
});

test('账本协作入口：名下无任何自建账本时温和引导新建账本', (t) => {
  const { instance, calls, restore } = createLedgersInstance({
    globalData: { currentLedger: { _id: 'l-member', name: '合租分摊' } },
  });
  t.after(restore);

  instance.setData({
    ledgers: [
      { _id: 'l-member', name: '合租分摊', role: 'member', roleTag: '成员', isShared: true },
      { _id: 'l-view', name: '父母账本', role: 'readonly', roleTag: '访客', isShared: true },
    ],
  });

  instance.onInviteMembers();
  assert.equal(calls.navigations.length, 0);
  assert.equal(instance.data.showInvitePicker, true);
  assert.equal(instance.data.invitePickerTitle, '暂无可邀请的自建账本');
  assert.deepEqual(instance.data.invitePickerItems.map((item) => item.id), ['__create__']);

  instance.onSelectInviteLedger({ detail: { id: '__create__' } });
  assert.equal(instance.data.showInvitePicker, false);
  assert.equal(instance.data.showCreateDialog, true);
});

test('账本加载根据当前激活账本角色同步更新 inviteEntryMuted 状态', async (t) => {
  const { instance, restore } = createLedgersInstance(
    {
      globalData: { openid: 'u1', currentLedger: { _id: 'l-member', name: '合租分摊' } },
    },
    async (route) => {
      if (route === 'ledger/list') {
        return {
          ledgers: [
            { _id: 'l-member', name: '合租分摊', type: 'shared', ownerOpenid: 'u2', memberOpenids: ['u1'] },
            { _id: 'l-own', name: '日常', type: 'personal', ownerOpenid: 'u1', memberOpenids: [] },
          ],
        };
      }
      return {};
    }
  );
  t.after(restore);

  await instance.loadLedgers(false);
  assert.equal(instance.data.inviteEntryMuted, true);
});
