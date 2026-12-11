const crypto = require("crypto");
const { getBriefPeriod } = require("./financial-brief-snapshot");
const { BRIEF_TONES, buildBriefCandidates, resolveBrief } = require("./financial-brief-evidence");
const {
  buildBriefTopics, buildTopicModelInput, resolveTopicModelChoice, applyTopicModelChoice,
} = require("./financial-brief-topics");
const { buildAiBriefPayload } = require("./financial-brief-ai-payload");

const TOPIC_AI_VERSION = 2;
const ALLOWED_AI_TAGS = new Set([
  "消费变化", "大额影响", "高频习惯", "预算节奏", "周期支出", "收入与结余", "记账完整度",
]);
function enabledTopicScenarios() {
  return (process.env.FINANCIAL_BRIEF_AI_SCENARIOS || "").split(",").map(value => value.trim()).filter(Boolean);
}

function topicInputFingerprint(input, report) {
  return crypto.createHash("sha256").update(JSON.stringify([input, report.topics.map(topic => topic.key)])).digest("hex");
}

function publicTopicReport(doc) {
  if (doc.aiTopicReport && doc.topicAiVersion === TOPIC_AI_VERSION) {
    return doc.aiTopicReport;
  }
  const report = buildBriefTopics(doc.evidenceSnapshot);
  const input = doc.mode === "month" && doc.topicAiVersion === TOPIC_AI_VERSION
    ? buildTopicModelInput(report, enabledTopicScenarios(), doc.tone) : null;
  const matches = input && doc.topicInputFingerprint === topicInputFingerprint(input, report);
  return applyTopicModelChoice(report, matches ? doc.topicChoice : null, input);
}
const { assertLedgerActive } = require("./ledger-state");

const SCHEMA_VERSION = 2;
const METRIC_VERSION = 2;
const PROMPT_VERSION = 4;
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
function normalizeAiTopicReport(raw, actionMap = {}, mode = "month") {
  if (!raw || typeof raw !== "object") return null;
  const headline = String(raw.headline || "").trim().slice(0, 32);
  const cardSummary = String(raw.cardSummary || "").trim().slice(0, 100);
  if (!headline || !cardSummary || !Array.isArray(raw.topics)) return null;

  const seenTopicKeys = new Set();
  const topics = raw.topics
    .slice(0, 4)
    .map((item, tIdx) => {
      if (!item || typeof item !== "object") return null;
      const title = String(item.title || "").trim().slice(0, 48);
      const explanation = String(item.explanation || "").trim().slice(0, 260);
      if (!title || !explanation) return null;

      let key = String(item.key || "").trim().slice(0, 48) || `ai-topic-${tIdx + 1}`;
      if (seenTopicKeys.has(key)) key = `${key}-${tIdx + 1}`;
      seenTopicKeys.add(key);

      const rawTag = String(item.tag || "").trim();
      const tag = ALLOWED_AI_TAGS.has(rawTag) ? rawTag : "";
      const priorityReason = String(item.priorityReason || "").trim().slice(0, 80);
      const advice = String(item.advice || "").trim().slice(0, 200);

      const evidenceRows = (Array.isArray(item.evidenceRows) ? item.evidenceRows : [])
        .slice(0, 4)
        .map((row) => ({
          label: String((row && row.label) || "").trim().slice(0, 40),
          value: String((row && row.value) || "").trim().slice(0, 40),
        }))
        .filter((row) => row.label && row.value);

      const usedActionIds = new Set();
      const actions = (Array.isArray(item.actionIds) ? item.actionIds : [])
        .map((id) => String(id || "").trim())
        .filter((id) => id && Object.prototype.hasOwnProperty.call(actionMap, id) && !usedActionIds.has(id) && usedActionIds.add(id))
        .slice(0, 2)
        .map((id) => actionMap[id]);

      const usedQuestionIds = new Set();
      const questions = (Array.isArray(item.questions) ? item.questions : [])
        .slice(0, 2)
        .map((q, qIdx) => {
          if (!q || typeof q !== "object") return null;
          const label = String(q.label || "").trim().slice(0, 48);
          const answer = String(q.answer || "").trim().slice(0, 220);
          if (!label || !answer) return null;
          let qId = String(q.id || "").trim().slice(0, 32) || `q-${tIdx + 1}-${qIdx + 1}`;
          if (usedQuestionIds.has(qId)) qId = `${qId}-${qIdx + 1}`;
          usedQuestionIds.add(qId);
          return { id: qId, label, answer };
        })
        .filter(Boolean);

      return {
        key,
        ...(tag ? { tag } : {}),
        ...(priorityReason ? { priorityReason } : {}),
        title,
        explanation,
        ...(advice ? { advice } : {}),
        evidence: {},
        evidenceRows,
        actions,
        questions,
      };
    })
    .filter(Boolean);

  if (!topics.length) return null;

  let annualProfile = null;
  if (mode === "year" && raw.annualProfile && typeof raw.annualProfile === "object") {
    const keyword = String(raw.annualProfile.keyword || "").trim().slice(0, 24);
    const peakInsight = String(raw.annualProfile.peakInsight || "").trim().slice(0, 120);
    const nextYearPlan = String(raw.annualProfile.nextYearPlan || "").trim().slice(0, 120);
    if (keyword || peakInsight || nextYearPlan) {
      annualProfile = { keyword, peakInsight, nextYearPlan };
    }
  }

  return {
    status: "ready",
    source: "ai",
    headline,
    cardSummary,
    ...(annualProfile ? { annualProfile } : {}),
    topics,
  };
}

function createBriefStore({ db, getLedgerRole, prioritizeTopics, generateFullBrief }) {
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
      const generationState = { token, expiresAt: Date.now() + 35000 };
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
      const totalBudgetMs = period.mode === "year" ? 22000 : 15000;
      const rawSnapshot = await loadSnapshot(openid, data, acquired.knownBudget);
      const { _aiRecords, ...snapshot } = rawSnapshot || {};
      if (Date.now() - started >= totalBudgetMs) throw error("BRIEF_STATISTICS_TIMEOUT");
      if (snapshot.syncRevision !== revision || snapshot.asOf !== period.asOf) throw error("ANALYSIS_SNAPSHOT_CHANGED");
      if (Buffer.byteLength(JSON.stringify(snapshot)) > 700 * 1024) throw error("BRIEF_SNAPSHOT_TOO_LARGE");

      const nextFingerprint = computeInputFingerprint(snapshot, tone);
      const prior = acquired.priorDoc;
      let record;
      const canReusePrior =
        prior &&
        prior.schemaVersion === SCHEMA_VERSION &&
        prior.metricVersion === METRIC_VERSION &&
        prior.promptVersion === PROMPT_VERSION &&
        (!acquired.useTopics || (!data.force && prior.topicVersion === 1 && prior.aiTopicReport && prior.topicAiVersion === TOPIC_AI_VERSION)) &&
        prior.inputFingerprint === nextFingerprint;
      if (canReusePrior) {
        const { generationState: _gs, _id: _docId, ...restPrior } = prior;
        const keepPriorAi = acquired.useTopics && prior.aiTopicReport && prior.topicAiVersion === TOPIC_AI_VERSION;
        record = {
          ...restPrior,
          ...(acquired.useTopics && !keepPriorAi ? resolveBrief(buildBriefCandidates(snapshot, type)) : {}),
          ...(acquired.useTopics && !keepPriorAi ? { generationSource: "rules", model: "" } : {}),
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
        const remaining = totalBudgetMs - (Date.now() - started);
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

        if (acquired.useTopics && (period.mode === "month" || period.mode === "year")) {
          const fullRemaining = totalBudgetMs - (Date.now() - started);
          if (generateFullBrief && fullRemaining > 1500) {
            const modelStarted = Date.now();
            let outcome = "invalid";
            try {
              const { payload, actionMap } = buildAiBriefPayload({
                snapshot,
                records: Array.isArray(_aiRecords) ? _aiRecords : [],
                ledger,
                tone,
              });
              const aiRes = await generateFullBrief(
                { mode: period.mode, tone, payload },
                fullRemaining
              );
              const aiReport = normalizeAiTopicReport(aiRes && aiRes.parsed, actionMap, period.mode);
              if (aiReport) {
                record.aiTopicReport = aiReport;
                record.topicAiVersion = TOPIC_AI_VERSION;
                record.headline = aiReport.headline;
                record.summary = aiReport.cardSummary;
                record.generationSource = "ai";
                record.model = (aiRes && aiRes.model) || "";
                outcome = "accepted";
              }
            } catch (err) {
              outcome = "provider_error";
              console.warn("[financial-brief] full ai generation fallback to rules", {
                mode: period.mode,
                code: (err && err.code) || "",
                message: (err && err.message) || "",
              });
            }
            console.info("[financial-brief] full ai generation", {
              mode: period.mode,
              outcome,
              elapsedMs: Date.now() - modelStarted,
            });
          } else if (period.mode === "month" && prioritizeTopics) {
            const report = buildBriefTopics(snapshot);
            const input = buildTopicModelInput(report, enabledTopicScenarios(), tone);
            const topicRemaining = totalBudgetMs - (Date.now() - started);
            const fingerprint = input ? topicInputFingerprint(input, report) : "";
            const alreadyTried = record.topicAiVersion === TOPIC_AI_VERSION && record.topicInputFingerprint === fingerprint;
            if (input && !alreadyTried && topicRemaining > 1000) {
              record.topicChoice = null;
              const modelStarted = Date.now();
              let outcome = "invalid";
              try {
                const result = await prioritizeTopics(input, topicRemaining);
                record.topicChoice = resolveTopicModelChoice(report, result.parsed, input);
                outcome = record.topicChoice ? "accepted" : "invalid";
              } catch (_) {
                outcome = "provider_error";
              }
              record.topicAiVersion = TOPIC_AI_VERSION;
              record.topicInputFingerprint = fingerprint;
              console.info("[financial-brief] topic generation", {
                outcome,
                elapsedMs: Date.now() - modelStarted,
                signals: input.topics.map(topic => topic.signal),
              });
            }
          }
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
module.exports = {
  TOPIC_AI_VERSION,
  PROMPT_VERSION,
  identity,
  stale,
  publicBrief,
  readDoc,
  computeInputFingerprint,
  normalizeTone,
  normalizeAiTopicReport,
  createBriefStore,
};
