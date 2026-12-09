const { db, ok, getUser } = require('../shared/helpers');
const { assertOpenid } = require('../validators/schemas');
const ALLOWED = ['userChosenPrimary', 'skinId', 'animationEnabled', 'incomeIsRed', 'briefTone'];
const SKINS = ['none', 'anniversary', 'anniv_cake', 'aurora', 'mountains'];
const BRIEF_TONES = ['gentle', 'concise', 'sharp'];

async function requireUser(openid) {
  assertOpenid(openid);
  const user = await getUser(openid);
  if (!user) { const error = new Error('请先登录'); error.code = 'LOGIN_REQUIRED'; throw error; }
  return user;
}
async function get(openid) {
  const user = await requireUser(openid);
  return ok({ appearance: user.appearance || {} });
}
async function update(openid, data = {}) {
  const user = await requireUser(openid);
  const patch = data.appearance;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length || Object.keys(patch).some(k => !ALLOWED.includes(k))) {
    const error = new Error('无效的外观设置'); error.code = 'INVALID_APPEARANCE'; throw error;
  }
  const valid = Object.keys(patch).every(k => {
    if (k === 'userChosenPrimary') return typeof patch[k] === 'string' && /^#[0-9a-f]{6}$/i.test(patch[k]);
    if (k === 'skinId') return SKINS.includes(patch[k]);
    if (k === 'briefTone') return BRIEF_TONES.includes(patch[k]);
    return typeof patch[k] === 'boolean';
  });
  if (!valid) { const error = new Error('无效的外观设置'); error.code = 'INVALID_APPEARANCE'; throw error; }
  const operationId = data.operationId;
  const match = typeof operationId === 'string' && /^([a-zA-Z0-9_-]{8,96}):([1-9][0-9]{0,14})$/.exec(operationId);
  if (operationId !== undefined && !match) {
    const error = new Error('无效的操作标识'); error.code = 'INVALID_OPERATION_ID'; throw error;
  }
  const appearance = await db.runTransaction(async transaction => {
    const ref = transaction.collection('users').doc(user._id);
    const current = (await ref.get()).data;
    const operations = current.appearanceOperations || {};
    if (match && (operations[match[1]] || 0) >= Number(match[2])) return current.appearance || {};
    const merged = { ...(current.appearance || {}), ...patch };
    if (merged.userChosenPrimary) merged.userChosenPrimary = merged.userChosenPrimary.toUpperCase();
    const update = { appearance: merged };
    if (match) update.appearanceOperations = { ...operations, [match[1]]: Number(match[2]) };
    await ref.update({ data: update });
    return merged;
  });
  return ok({ appearance });
}
module.exports = { get, update };
