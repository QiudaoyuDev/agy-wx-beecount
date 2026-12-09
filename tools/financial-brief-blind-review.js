const { randomInt } = require("node:crypto");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { getBriefPeriod } = require("../cloudfunctions/yueji/shared/financial-brief-snapshot");
const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
const { buildBriefTopics, buildTopicModelInput, applyTopicModelChoice } = require("../cloudfunctions/yueji/shared/financial-brief-topics");
const { prioritizeFinancialBriefWithGemini } = require("../cloudfunctions/yueji/shared/gemini-client");

const today = "2026-12-15";
const matrices = {
  frequency: n => [Array(7).fill(60 + n), Array(11).fill(60 + n)],
  average: n => [Array(7).fill(60 + n), Array(7).fill(95 + n)],
  one_off: n => [Array(7).fill(60 + n), [...Array(6).fill(60 + n), 540 + n]],
};
const selectors = ["frequency", "average", "one_off", "recurring", "budget", "change"];

function entries(month, category, amounts) {
  return amounts.map((amount, index) => ({ _id: month + category + index,
    date: month + "-" + String(index + 1).padStart(2, "0"), type: "expense", amount,
    categoryId: category, categoryName: category === "food" ? "餐饮" : "家庭服务",
  }));
}

function buildCases() {
  const period = getBriefPeriod("month", "2026-12", today);
  return Object.entries(matrices).flatMap(([group, matrix]) => Array.from({ length: 10 }, (_, n) => {
    const [prior, current] = matrix(n);
    const recurring = n % 2 === 0;
    const records = [...entries("2026-11", "food", prior), ...entries("2026-12", "food", current)];
    if (recurring) {
      ["2026-10", "2026-11", "2026-12"].forEach(month => records.push(...entries(month, "service", [80 + n])));
    }
    const ledger = { budgetEnabled: true, monthlyBudget: n % 3 === 0 ? 500 : 2400 };
    const snapshot = buildFinancialMetrics(period, records, ledger, today);
    const report = buildBriefTopics(snapshot);
    const input = buildTopicModelInput(report, selectors, "gentle");
    return { id: group + "-" + (n + 1), group,
      context: { prior: prior.length, current: current.length, hasPeriodicPattern: recurring,
        budget: snapshot.budget.amountCents, categoryCents: snapshot.categoryDrivers.find(x => x.key === "expense:food").deltaCents },
      report, input };
  }));
}

function blindView(report) {
  return report.topics.map(topic => ({
    title: topic.title, explanation: topic.explanation, evidence: topic.evidence,
    priorityReason: topic.priorityReason, actions: topic.actions.map(action => action.label),
  }));
}

async function main(outputDir) {
  if (!outputDir) throw new Error("Specify a new output directory");
  if (!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)) throw new Error("Gemini credentials are missing");
  mkdirSync(outputDir);
  const review = [];
  const key = [];
  for (const item of buildCases()) {
    let candidate = applyTopicModelChoice(item.report, null, item.input);
    let status = "ineligible";
    if (item.input) {
      try {
        const { parsed } = await prioritizeFinancialBriefWithGemini(item.input, 7000);
        candidate = applyTopicModelChoice(item.report, parsed, item.input);
        status = candidate.source === "ai" ? "accepted" : "invalid";
      } catch (_) {
        status = "provider_error";
      }
    }
    const modelFirst = randomInt(2) === 0;
    const base = blindView(item.report);
    const alternative = blindView(candidate);
    review.push({ id: item.id, context: item.context, A: modelFirst ? alternative : base, B: modelFirst ? base : alternative });
    key.push({ id: item.id, scenario: item.group, model: modelFirst ? "A" : "B", status });
  }
  writeFileSync(path.join(outputDir, "review.json"), JSON.stringify(review, null, 2));
  writeFileSync(path.join(outputDir, "key.json"), JSON.stringify(key, null, 2));
}
if (require.main === module) {
  main(process.argv[2]).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { buildCases };
