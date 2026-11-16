function success(data = {}) {
  return { ok: true, success: true, data };
}
function failure(code, message) {
  return { ok: false, success: false, code, message, error: { code, message } };
}
module.exports = { success, failure };
