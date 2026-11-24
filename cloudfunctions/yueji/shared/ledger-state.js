function assertLedgerActive(ledger) {
  if (!ledger) throw new Error("LEDGER_NOT_FOUND");
  if (ledger.deletionState === "deleting") {
    const error = new Error("账本正在删除，请稍后重试");
    error.code = "LEDGER_DELETION_IN_PROGRESS";
    throw error;
  }
}

function assertNoAccountMigration(ledger) {
  assertLedgerActive(ledger);
  if (ledger.accountMigrationId) {
    const error = new Error("账本正在迁移资产账户，请稍后重试");
    error.code = "ACCOUNT_MIGRATION_IN_PROGRESS";
    throw error;
  }
}

module.exports = { assertLedgerActive, assertNoAccountMigration };
