const crypto = require("crypto");
const { getBriefPeriod } = require("./financial-brief-snapshot");
const { BRIEF_TONES, buildBriefCandidates, resolveBrief } = require("./financial-brief-evidence");
const {
  buildBriefTopics, buildTopicModelInput, resolveTopicModelChoice, applyTopicModelChoice,
} = require("./financial-brief-topics");

const TOPIC_AI_VERSION = 1;
function enabledTopicScenarios() {
  return (process.env.FINANCIAL_BRIEF_AI_SCENARIOS || "").split(",").map(value => value.trim()).filter(Boolean);
}

function topicInputFingerprint(input, report) {
  return crypto.createHash("sha256").update(JSON.stringify([input, report.topics.map(topic => topic.key)])).digest("hex");
}

function publicTopicReport(doc) {
  const report = buildBriefTopics(doc.evidenceSnapshot);
  const input = doc.mode === "month" && doc.topicAiVersion === TOPIC_AI_VERSION
    ? buildTopicModelInput(report, enabledTopicScenarios(), doc.tone) : null;
  const matches = input && doc.topicInputFingerprint === topicInputFingerprint(input, report);
  return applyTopicModelChoice(report, matches ? doc.topicChoice : null, input);
}
const { assertLedgerActive } = require("./ledger-state");

const SCHEMA_VERSION = 2;
const METRIC_VERSION = 2;
const PROMPT_VERSION = 2;
const UNIFIED_TYPE = "all";

function error(code) {
  return Object.assign(new Error(code), { code });
}
function normalizeTone(tone) {
  return BRIEF_TONES.includes(tone) ? tone : "gentle";
}
function identity(ledgerId, data, today) {
  const { mode, anchor } = data;
  const type = data.type || UNIFIED_TYPE;
  if (!["income", "expense", "balance", "all"].includes(type)) throw error("INVALID_INSIGHT_INPUT");
  const period = getBriefPeriod(mode, anchor, today);
  const id = crypto.createHash("sha256").update(JSON.stringify([ledgerId, mode, anchor, UNIFIED_TYPE])).digest("hex");
  return { id, period, type: UNIFIED_TYPE };
}
function computeInputFingerprint(snapshot, tone = "gentle") {
  const c = snapshot.cashflow || {};
  const b = snapshot.budget || null;
  const q = snapshot.dataQuality || null;
  const stableView = {
    mode: snapshot.mode,
    anchor: snapshot.anchor,
    tone: normalizeTone(tone),
    cashflow: {
      incomeCents: c.incomeCents,
      expenseCents: c.expenseCents,
      balanceCents: c.balanceCents,
      incomeCount: c.incomeCount,
      expenseCount: c.expenseCount,
      recordCount: c.recordCount,
    },
    complete: snapshot.complete,
    future: snapshot.future,
    referenceRecordCount: snapshot.referenceRecordCount,
    comparison: snapshot.comparison,
    categoryDrivers: snapshot.categoryDrivers,
    spendingBehavior: snapshot.spendingBehavior,
    budget: b ? {
      status: b.status,
      amountCents: b.amountCents,
      usedCents: b.usedCents,
      source: b.source,
      categories: (b.categories || []).map(item => ({
        categoryId: item.categoryId,
        amountCents: item.amountCents,
        usedCents: item.usedCents,
        status: item.status,
      })),
    } : null,
    incomeStability: snapshot.incomeStability,
    family: snapshot.family,
    trends: snapshot.trends,
    dataQuality: q ? {
      recordCount: q.recordCount,
      futureCount: q.futureCount,
      recordedRange: q.recordedRange,
      otherCategoryShare: q.otherCategoryShare,
      missingAccountShare: q.missingAccountShare,
      legacyAccountShare: q.legacyAccountShare,
      familyMissingPayerShare: q.familyMissingPayerShare,
      familyMissingConsumerShare: q.familyMissingConsumerShare,
      familyMissingIncomeShare: q.familyMissingIncomeShare,
      missingCategoryCount: q.missingCategoryCount,
      missingAccountCount: q.missingAccountCount,
      missingIncomeMonths: q.missingIncomeMonths,
      insufficientDistribution: q.insufficientDistribution,
    } : null,
    recurring: snapshot.recurring || [],
    recurringTotalCents: snapshot.recurringTotalCents || 0,
    anomalies: snapshot.anomalies || [],
    streakDays: snapshot.streak ? snapshot.streak.days : 0,
  };
  return crypto.createHash("sha256").update(JSON.stringify(stableView)).digest("hex");
}
function stale(doc, ledger) {
  return doc.schemaVersion !== SCHEMA_VERSION || doc.metricVersion !== METRIC_VERSION ||
    doc.promptVersion !== PROMPT_VERSION || doc.syncRevision !== (Number(ledger.syncRevision) || 0);
}
function publicBrief(doc, ledger, period) {
  if (!doc || !doc.headline) return null;
  const { generationState, generatedBy, _id, ...brief } = doc;
  return {
    ...brief,
    ...(doc.topicVersion === 1 && doc.evidenceSnapshot ? { topicReport: publicTopicReport(doc) } : {}),
    isStale: stale(doc, ledger, period),
  };
}
async function readDoc(ref) {
  try {
    return (await ref.get()).data || null;
  } catch (err) {
    if (/document[^\n]*(?:does not exist|not found|not exist)/i.test(err.errMsg || err.message || "")) return null;
    throw err;
  }
}
function createBriefStore({ db, getLedgerRole, prioritizeTopics }) {
  function check(ledger, openid, revision) {
    assertLedgerActive(ledger);
    if (ledger.categoryDeletionId || ledger.categoryRepairState || ledger.accountMigrationId) throw error("ANALYSIS_SNAPSHOT_CHANGED");
    if (!["owner", "member"].includes(getLedgerRole(openid, ledger))) throw error("READONLY_LEDGER");
    if ((Number(ledger.syncRevision) || 0) !== revision) throw error("ANALYSIS_SNAPSHOT_CHANGED");
  }
  async function generate(openid, ledger, data, today, loadSnapshot, choose) {
    const started = Date.now();
    const { id, period, type } = identity(ledger._id, data, today);
    const tone = normalizeTone(data.tone);
    const revision = Number(ledger.syncRevision) || 0;
    check(ledger, openid, revision);
    const token = crypto.randomBytes(16).toString("hex");
    const acquired = await db.runTransaction(async tx => {
      const current = (await tx.collection("ledgers").doc(ledger._id).get()).data;
      check(current, openid, revision);
      const ref = tx.collection("aiInsights").doc(id);
      const old = await readDoc(ref);
      const useTopics = data.topicVersion === 1 || Boolean(old && old.topicVersion === 1);
      const hasTopics = !useTopics || Boolean(old && old.topicVersion === 1);
      if (useTopics && period.mode === "all") throw error("INVALID_INSIGHT_INPUT");
      if (old && old.headline && hasTopics && !stale(old, current, period) && !data.force) {
        return { cached: publicBrief(old, current, period) };
      }
      if (old && old.generationState && old.generationState.expiresAt > Date.now()) throw error("BRIEF_GENERATING");
      const generationState = { token, expiresAt: Date.now() + 25000 };
      if (old) {
        // CloudBase expands plain objects into nested updates. Replace the field when the prior lease is null.
        await ref.update({ data: { generationState: db.command.set(generationState) } });
      } else {
        await ref.set({ data: { ledgerId: ledger._id, mode: period.mode, anchor: period.anchor, type, generationState } });
      }
      const priorBudget = old && old.schemaVersion === 2 && old.evidenceSnapshot && old.evidenceSnapshot.budget;
      return {
        useTopics,
        priorDoc: old && old.headline ? old : null,
        knownBudget: priorBudget && ["current_settings", "saved_snapshot"].includes(priorBudget.source)
          ? { ...priorBudget, settingsAsOf: priorBudget.settingsAsOf || old.asOf }
          : null,
      };
    });
    if (acquired.cached) return acquired.cached;
    try {
      const snapshot = await loadSnapshot(openid, data, acquired.knownBudget);
      if (Date.now() - started >= 15000) throw error("BRIEF_STATISTICS_TIMEOUT");
      if (snapshot.syncRevision !== revision || snapshot.asOf !== period.asOf) throw error("ANALYSIS_SNAPSHOT_CHANGED");
      if (Buffer.byteLength(JSON.stringify(snapshot)) > 700 * 1024) throw error("BRIEF_SNAPSHOT_TOO_LARGE");

      const nextFingerprint = computeInputFingerprint(snapshot, tone);
      const prior = acquired.priorDoc;
      let record;
      if (
        prior &&
        prior.schemaVersion === SCHEMA_VERSION &&
        prior.metricVersion === METRIC_VERSION &&
        prior.promptVersion === PROMPT_VERSION &&
        (!acquired.useTopics || prior.topicVersion === 1) &&
        prior.inputFingerprint === nextFingerprint
      ) {
        const { generationState: _gs, _id: _docId, ...restPrior } = prior;
        record = {
          ...restPrior,
          ...(acquired.useTopics ? resolveBrief(buildBriefCandidates(snapshot, type)) : {}),
          ...(acquired.useTopics ? { generationSource: "rules", model: "" } : {}),
          asOf: period.asOf,
          periodRange: snapshot.periodRange,
          comparisonRange: snapshot.comparisonRange,
          syncRevision: revision,
          evidenceSnapshot: snapshot,
          qualityFlags: snapshot.dataQuality,
        };
      } else {
        const candidates = buildBriefCandidates(snapshot, type);
        let selected;
        let model = "";
        const remaining = 15000 - (Date.now() - started);
        if (!acquired.useTopics && remaining > 1000 && snapshot.cashflow.recordCount >= 5) {
          try {
            const result = await choose(candidates, remaining, { tone });
            selected = result.parsed;
            model = result.model;
          } catch (_) {}
        }
        const resolved = resolveBrief(candidates, selected, { tone });
        record = {
          ledgerId: ledger._id,
          mode: period.mode,
          anchor: period.anchor,
          type,
          tone,
          schemaVersion: SCHEMA_VERSION,
          ...(acquired.useTopics ? { topicVersion: 1 } : {}),
          metricVersion: METRIC_VERSION,
          promptVersion: PROMPT_VERSION,
          asOf: period.asOf,
          periodRange: snapshot.periodRange,
          comparisonRange: snapshot.comparisonRange,
          syncRevision: revision,
          inputFingerprint: nextFingerprint,
          evidenceSnapshot: snapshot,
          qualityFlags: snapshot.dataQuality,
          ...resolved,
          model: resolved.generationSource === "ai" ? model : "",
          generatedAt: Date.now(),
        };
      }

      if (acquired.useTopics && period.mode === "month") {
        const report = buildBriefTopics(snapshot);
        const input = buildTopicModelInput(report, enabledTopicScenarios(), tone);
        const remaining = 15000 - (Date.now() - started);
        const fingerprint = input ? topicInputFingerprint(input, report) : "";
        const alreadyTried = record.topicAiVersion === TOPIC_AI_VERSION && record.topicInputFingerprint === fingerprint;
        if (input && !alreadyTried && prioritizeTopics && remaining > 1000) {
          record.topicChoice = null;
          const modelStarted = Date.now();
          let outcome = "invalid";
          try {
            const result = await prioritizeTopics(input, remaining);
            record.topicChoice = resolveTopicModelChoice(report, result.parsed, input);
            outcome = record.topicChoice ? "accepted" : "invalid";
          } catch (_) {
            outcome = "provider_error";
          }
          record.topicAiVersion = TOPIC_AI_VERSION;
          record.topicInputFingerprint = fingerprint;
          console.info("[financial-brief] topic generation", { outcome, elapsedMs: Date.now() - modelStarted,
            signals: input.topics.map(topic => topic.signal) });
        }
      }

      await db.runTransaction(async tx => {
        const current = (await tx.collection("ledgers").doc(ledger._id).get()).data;
        check(current, openid, revision);
        const ref = tx.collection("aiInsights").doc(id);
        const existing = await readDoc(ref);
        if (!existing || !existing.generationState || existing.generationState.token !== token || existing.generationState.expiresAt <= Date.now()) {
          throw error("BRIEF_GENERATION_EXPIRED");
        }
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
          if (existing && existing.generationState && existing.generationState.token === token) {
            await ref.update({ data: { generationState: null } });
          }
        });
      } catch (_) {}
      throw err;
    }
  }
  return { generate };
}
module.exports = { identity, stale, publicBrief, readDoc, computeInputFingerprint, normalizeTone, createBriefStore };
