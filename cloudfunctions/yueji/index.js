const cloud = require("wx-server-sdk");
const { success, failure } = require("./shared/response");
const { toFailure } = require("./shared/errors");
const { assertObject } = require("./validators/schemas");
const authHandler = require("./handlers/auth.handler");
const ledgerHandler = require("./handlers/ledger.handler");
const recordHandler = require("./handlers/record.handler");
const recordSearchHandler = require("./handlers/record-search.handler");
const categoryHandler = require("./handlers/category.handler");
const tagHandler = require("./handlers/tag.handler");
const dashboardHandler = require("./handlers/dashboard.handler");
const analysisHandler = require("./handlers/analysis.handler");
const budgetHandler = require("./handlers/budget.handler");
const settingsHandler = require("./handlers/settings.handler");
const appearanceHandler = require("./handlers/appearance.handler");
const feedback = require("./actions/feedback");
const accountHandler = require("./handlers/account.handler");
const aiHandler = require("./handlers/ai.handler");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 包装：handler 统一接收 (openid, payload)，返回 { ok, data } 或抛错
function wrap(handler) {
  return async (context, payload) => {
    try {
      const result = await handler(context.openid, payload);
      if (result && result.success) return { success: true, data: result.data || {} };
      const code = (result && result.code) || "REQUEST_FAILED";
      const message = (result && result.message) || "Request failed";
      return { success: false, code, message };
    } catch (error) {
      const code = error.code || "INTERNAL_ERROR";
      const message = error.message || "Internal error";
      return { success: false, code, message };
    }
  };
}

const routes = {
  "auth/login": wrap(authHandler.login),
  "user/stats/get": wrap(authHandler.getUserStatsProfile),
  "auth/profile/update": wrap(authHandler.updateProfile),
  "appearance/get": wrap(appearanceHandler.get),
  "appearance/update": wrap(appearanceHandler.update),
  "ledger/create": wrap(ledgerHandler.createLedger),
  "ledger/first/create": wrap(ledgerHandler.createFirstLedger),
  "ledger/update": wrap(ledgerHandler.updateLedger),
  "ledger/list": wrap(ledgerHandler.listLedgers),
  "ledger/sync": wrap(ledgerHandler.syncLedgers),
  "ledger/current/set": wrap(ledgerHandler.setCurrentLedger),
  "ledger/members/get": wrap(ledgerHandler.getLedgerMembers),
  "ledger/members/remove": wrap(ledgerHandler.removeLedgerMember),
  "ledger/members/leave": wrap(ledgerHandler.leaveLedger),
  "ledger/members/role": wrap(ledgerHandler.changeLedgerMemberRole),
  "ledger/owner-transfer/request": wrap(ledgerHandler.requestOwnerTransfer),
  "ledger/owner-transfer/accept": wrap(ledgerHandler.acceptOwnerTransfer),
  "ledger/owner-transfer/cancel": wrap(ledgerHandler.cancelOwnerTransfer),
  "ledger/delete": wrap(ledgerHandler.deleteLedger),
  "ledger/dashboard/get": wrap(dashboardHandler.getDashboard),
  "ledger/analysis/get": wrap(analysisHandler.getAnalysis),
  "ledger/analysis/compare": wrap(analysisHandler.getPeriodComparison),
  "ledger/budget/update": wrap(budgetHandler.updateBudget),
  "ledger/budget/overview/get": wrap(budgetHandler.getBudgetOverview),
  "ledger/budget/settings/update": wrap(budgetHandler.updateBudgetSettings),
  "ledger/budget/category/upsert": wrap(budgetHandler.upsertCategoryBudget),
  "ledger/budget/category/delete": wrap(budgetHandler.deleteCategoryBudget),
  "ledger/quick-amounts/update": wrap(settingsHandler.updateQuickAmounts),
  "ledger/accounts/update": wrap(settingsHandler.updateAccounts),
  "asset/accounts/get": wrap(accountHandler.getAccounts),
  "asset/accounts/update": wrap(accountHandler.updateAccounts),
  "asset/accounts/delete": wrap(accountHandler.deleteAccount),
  "asset/accounts/restore": wrap(accountHandler.restoreAccount),
  "asset/accounts/purge": wrap(accountHandler.purgeAccount),
  "asset/accounts/migrate-to-ledger": wrap(accountHandler.migrateAccountToLedger),
  "asset/net-worth/trend": wrap(accountHandler.getNetWorthTrend),
  "asset/records/list": wrap(accountHandler.listAccountRecords),
  "record/create": wrap(recordHandler.createRecord),
  "record/batch-create": wrap(recordHandler.batchCreateRecords),
  "record/batch-create-v2": wrap(recordHandler.batchCreateRecordsV2),
  "record/get": wrap(recordHandler.getRecord),
  "record/list": wrap(recordHandler.listRecords),
  "record/search": wrap(recordSearchHandler.searchRecords),
  "record/update": wrap(recordHandler.updateRecord),
  "record/delete": wrap(recordHandler.deleteRecord),
  "record/import": wrap(recordHandler.importRecords),
  "record/import/preview": wrap(recordHandler.previewImport),
  "record/import/upload-ticket": wrap(recordHandler.createImportUpload),
  "record/import/upload-abandon": wrap(recordHandler.abandonImportUpload),
  "record/import/cancel": wrap(recordHandler.cancelImportPreview),
  "record/import/cleanup": wrap(recordHandler.retryImportFileCleanup),
  "record/import/cleanup/sweep": wrap(recordHandler.sweepImportFileCleanup),
  "record/import/previews": wrap(recordHandler.listImportPreviews),
  "record/import/template": wrap(recordHandler.getImportTemplate),
  "category/list": wrap(categoryHandler.listCategories),
  "category/reorder": wrap(categoryHandler.reorderCategories),
  "category/migrate": wrap(categoryHandler.migrateCategory),
  "category/save": wrap(categoryHandler.saveCategory),
  "category/delete": wrap(categoryHandler.removeCategory),
  "tag/list": wrap(tagHandler.listTags),
  "tag/save": wrap(tagHandler.saveTag),
  "tag/delete": wrap(tagHandler.deleteTag),
  "tag/reorder": wrap(tagHandler.reorderTags),
  "tag/generate-default": wrap(tagHandler.generateDefaultTags),
  "tag/clear-unused": wrap(tagHandler.clearUnusedTags),
  "invite/create": wrap(ledgerHandler.createLedgerInviteToken),
  "invite/list": wrap(ledgerHandler.listLedgerInvites),
  "invite/revoke": wrap(ledgerHandler.revokeLedgerInvite),
  "invite/preview": wrap(ledgerHandler.previewLedgerInvite),
  "invite/join-token": wrap(ledgerHandler.joinLedgerByInviteToken),
  "feedback/create": feedback.create,
  "feedback/list": feedback.list,
  "ai/receipt/parse": wrap(aiHandler.parseReceipt),
  "ai/voice/parse": wrap(aiHandler.parseVoice),
  "ai/analysis/insight": wrap(aiHandler.generateAnalysisInsight),
  "ai/analysis/insight/get": wrap(aiHandler.getAnalysisInsight),
};

function logRequest(fields) {
  console.info(JSON.stringify({ type: "yueji", ...fields }));
}

const sensitiveFieldPattern = /password|token|secret|credential|authorization|cookie|session|code|note|remark|nickname|avatarurl|phone|mobile|email|openid|rows|content|rawtext|image|base64/i;

function sanitizePayload(value, depth = 0) {
  if (typeof value === "string") return value.slice(0, 1000);
  if (value === null || typeof value !== "object") return value;
  if (depth >= 3) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizePayload(item, depth + 1));
  }
  return Object.keys(value)
    .slice(0, 30)
    .reduce((result, key) => {
      result[key] = sensitiveFieldPattern.test(key)
        ? "[REDACTED]"
        : sanitizePayload(value[key], depth + 1);
      return result;
    }, {});
}

async function writeErrorLog(fields) {
  let timer = null;
  try {
    await Promise.race([
      db.collection("errorLogs").add({
        data: { type: "yuejiError", occurredAt: new Date(), status: "failure", ...fields },
      }),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 500);
        if (timer && typeof timer.unref === "function") timer.unref();
      }),
    ]);
  } catch (error) {
    console.warn("Failed to write yueji error log", error);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

exports.main = async (event = {}) => {
  const startedAt = Date.now();
  const requestId = String(
    event.requestId || "req_" + startedAt + "_" + Math.random().toString(36).slice(2, 8)
  );
  const route = String(event.route || "");
  const payload = event.payload || {};
  const handler = routes[route];
  const ledgerId = String(payload.ledgerId || "");
  let openid;
  if (!handler) {
    logRequest({
      requestId,
      route,
      ledgerId,
      status: "failure",
      code: "ROUTE_NOT_FOUND",
      durationMs: Date.now() - startedAt,
    });
    try {
      ({ OPENID: openid } = cloud.getWXContext());
    } catch (error) {
      console.warn("Failed to get OpenID for yueji error log", error);
    }
    await writeErrorLog({
      requestId,
      route,
      openid,
      ledgerId,
      code: "ROUTE_NOT_FOUND",
      message: "Unknown route",
      durationMs: Date.now() - startedAt,
      ...(route === "record/batch-create-v2" || route === "ai/receipt/parse" || route === "ai/voice/parse" || route === "ai/analysis/insight" || route === "ai/analysis/insight/get" ? {} : { payload: sanitizePayload(payload) }),
    });
    return failure("ROUTE_NOT_FOUND", "Unknown route");
  }
  try {
    assertObject(payload);
    ({ OPENID: openid } = cloud.getWXContext());
    const result = await handler({ openid, route, requestId }, payload);
    if (!result || !result.success) {
      const code = (result && result.code) || "REQUEST_FAILED";
      logRequest({
        requestId,
        route,
        openid,
        ledgerId,
        status: "failure",
        code,
        durationMs: Date.now() - startedAt,
      });
      const message = (result && result.message) || "Request failed";
      await writeErrorLog({
        requestId,
        route,
        openid,
        ledgerId,
        code,
        message,
        durationMs: Date.now() - startedAt,
        ...(route === "record/batch-create-v2" || route === "ai/receipt/parse" || route === "ai/voice/parse" || route === "ai/analysis/insight" || route === "ai/analysis/insight/get" ? {} : { payload: sanitizePayload(payload) }),
      });
      return failure(code, message);
    }
    logRequest({
      requestId,
      route,
      openid,
      ledgerId,
      status: "success",
      durationMs: Date.now() - startedAt,
    });
    return success(result.data || {});
  } catch (error) {
    const normalized = toFailure(error);
    console.error(
      JSON.stringify({
        type: "yueji",
        requestId,
        route,
        ledgerId,
        status: "failure",
        code: normalized.code,
        durationMs: Date.now() - startedAt,
        stack: error.stack,
      })
    );
    if (!openid) {
      try {
        ({ OPENID: openid } = cloud.getWXContext());
      } catch (contextError) {
        console.warn("Failed to get OpenID for yueji error log", contextError);
      }
    }
    await writeErrorLog({
      requestId,
      route,
      openid,
      ledgerId,
      code: normalized.code,
      message: normalized.message,
      durationMs: Date.now() - startedAt,
      ...(route === "record/batch-create-v2" || route === "ai/receipt/parse" || route === "ai/voice/parse" || route === "ai/analysis/insight" || route === "ai/analysis/insight/get" ? {} : { payload: sanitizePayload(payload) }),
      ...(typeof error.stack === "string" ? { stack: error.stack.slice(0, 4000) } : {}),
    });
    return failure(normalized.code, normalized.message);
  }
};
