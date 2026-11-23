const { createRecordEditorPage } = require('../../utils/record-editor-core');

Page(createRecordEditorPage({
  isTabPage: false,
  getAppFn: getApp,
  cloud: require('../../utils/cloud'),
  icons: require('../../utils/icons'),
  format: require('../../utils/format'),
  accountTypes: require('../../utils/account-types'),
}));
