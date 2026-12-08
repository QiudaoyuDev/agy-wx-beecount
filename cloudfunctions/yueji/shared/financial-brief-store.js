const crypto = require("crypto");
const { getBriefPeriod } = require("./financial-brief-snapshot");
const { buildBriefCandidates, resolveBrief } = require("./financial-brief-evidence");
const { assertLedgerActive } = require("./ledger-state");

const SCHEMA_VERSION = 2;
const METRIC_VERSION = 1;
const PROMPT_VERSION = 1;
function error(code) {
  return Object.assign(new Error(code), { code });
}
function identity(ledgerId, data, today) {
  const { mode, anchor, type } = data;
  if (!["income","expense","balance"].includes(type)) throw error("INVALID_INSIGHT_INPUT");
  const period = getBriefPeriod(mode, anchor, today);
  const id = crypto.createHash("sha256").update(JSON.stringify([ledgerId, mode, anchor, type])).digest("hex");
  return { id, period, type };
}
function stale(doc, ledger, period) {
  return doc.schemaVersion !== SCHEMA_VERSION || doc.metricVersion !== METRIC_VERSION ||
    doc.promptVersion !== PROMPT_VERSION || doc.syncRevision !== (Number(ledger.syncRevision) || 0) ||
    doc.asOf !== period.asOf;
}
function publicBrief(doc, ledger, period) {
  if (!doc || !doc.headline) return null;
  const { generationState, generatedBy, _id, ...brief } = doc;
  return { ...brief, isStale: stale(doc, ledger, period) };
}
async function readDoc(ref) {
  try {
    return (await ref.get()).data || null;
  } catch (err) {
    if (/document[^\n]*(?:does not exist|not found|not exist)/i.test(err.errMsg || err.message || "")) return null;
    throw err;
  }
}
function createBriefStore({ db, getLedgerRole }) {
  function check(ledger, openid, revision) {
    assertLedgerActive(ledger);
    if (ledger.categoryDeletionId || ledger.categoryRepairState || ledger.accountMigrationId) throw error("ANALYSIS_SNAPSHOT_CHANGED");
    if (!["owner","member"].includes(getLedgerRole(openid, ledger))) throw error("READONLY_LEDGER");
    if ((Number(ledger.syncRevision) || 0) !== revision) throw error("ANALYSIS_SNAPSHOT_CHANGED");
  }
  async function generate(openid, ledger, data, today, loadSnapshot, choose) {
    const started = Date.now();
    const { id, period, type } = identity(ledger._id, data, today);
    const revision = Number(ledger.syncRevision) || 0;
    check(ledger, openid, revision);
    const token = crypto.randomBytes(16).toString("hex");
    const acquired = await db.runTransaction(async tx => {
      const current = (await tx.collection("ledgers").doc(ledger._id).get()).data;
      check(current, openid, revision);
      const ref = tx.collection("aiInsights").doc(id);
      const old = await readDoc(ref);
      if (old && old.headline && !stale(old, current, period) &&
        (!data.force || Date.now() - old.generatedAt < 30000)) return { cached: publicBrief(old, current, period) };
      if (old && old.generationState && old.generationState.expiresAt > Date.now()) throw error("BRIEF_GENERATING");
      const generationState = { token, expiresAt: Date.now() + 25000 };
      if (old) await ref.update({ data: { generationState } });
      else await ref.set({ data: { ledgerId: ledger._id, mode: period.mode, anchor: period.anchor, type, generationState } });
      const priorBudget = old && old.schemaVersion === 2 && old.evidenceSnapshot && old.evidenceSnapshot.budget;
      return { acquired: true, knownBudget: priorBudget && ["current_settings", "saved_snapshot"].includes(priorBudget.source)
        ? { ...priorBudget, settingsAsOf: priorBudget.settingsAsOf || old.asOf } : null };
    });
    if (acquired.cached) return acquired.cached;
    try {
      const snapshot = await loadSnapshot(openid, data, acquired.knownBudget);
      if (Date.now() - started >= 15000) throw error("BRIEF_STATISTICS_TIMEOUT");
      if (snapshot.syncRevision !== revision || snapshot.asOf !== period.asOf) throw error("ANALYSIS_SNAPSHOT_CHANGED");
      const candidates = buildBriefCandidates(snapshot, type);
      let selected;
      let model = "";
      const remaining = 15000 - (Date.now() - started);
      if (remaining > 1000 && snapshot.cashflow.recordCount >= 5) {
        try {
          const result = await choose(candidates, remaining);
          selected = result.parsed;
          model = result.model;
        } catch (_) {}
      }
      const resolved = resolveBrief(candidates, selected);
      if (Buffer.byteLength(JSON.stringify(snapshot)) > 700 * 1024) throw error("BRIEF_SNAPSHOT_TOO_LARGE");
      const record = { ledgerId: ledger._id, mode: period.mode, anchor: period.anchor, type,
        schemaVersion: SCHEMA_VERSION, metricVersion: METRIC_VERSION, promptVersion: PROMPT_VERSION,
        asOf: period.asOf, periodRange: snapshot.periodRange, comparisonRange: snapshot.comparisonRange,
        syncRevision: revision, inputFingerprint: crypto.createHash("sha256").update(JSON.stringify(snapshot)).digest("hex"),
        evidenceSnapshot: snapshot, qualityFlags: snapshot.dataQuality, ...resolved,
        model: resolved.generationSource === "ai" ? model : "", generatedAt: Date.now() };
      await db.runTransaction(async tx => {
        const current = (await tx.collection("ledgers").doc(ledger._id).get()).data;
        check(current, openid, revision);
        const ref = tx.collection("aiInsights").doc(id);
        const existing = await readDoc(ref);
        if (!existing || !existing.generationState || existing.generationState.token !== token || existing.generationState.expiresAt <= Date.now()) throw error("BRIEF_GENERATION_EXPIRED");
        try {
          await ref.set({ data: { ...record, generationState: null } });
        } catch (_) {
          throw error("BRIEF_SAVE_FAILED");
        }
      });
      return publicBrief(record, ledger, period);
    } catch (err) {
      // 原简报始终保留；租约由本次任务释放或自然过期。
      try {
        await db.runTransaction(async tx => {
          const ref = tx.collection("aiInsights").doc(id);
          const existing = await readDoc(ref);
          if (existing && existing.generationState && existing.generationState.token === token) await ref.update({ data: { generationState: null } });
        });
      } catch (_) {}
      throw err;
    }
  }
  return { generate };
}
module.exports = { identity, stale, publicBrief, readDoc, createBriefStore };
