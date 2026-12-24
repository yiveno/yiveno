/**
 * 划词浮层函数表（晚绑定，破 render↔actions↔events 环依赖）。
 * 赋值发生在各域模块加载时；调用发生在 boot 之后。
 * 表项为 Function（禁 any）；DOM/chrome 监听器在注册点收窄为 EventListener。
 */
/* eslint-disable @typescript-eslint/no-unsafe-function-type -- 晚绑定函数表：调用点保留宽松可调用，签名在赋值点收窄 */
export type ToolbarFns = {
  isExtensionContextValid: Function
  isContextInvalidatedError: Function
  ensureLiveContext: Function
  t: Function
  safeT: Function
  runGuarded: Function
  clearShowTimer: Function
  clearHideTimer: Function
  pauseHideTimer: Function
  resumeHideTimer: Function
  getSelectionRect: Function
  getSelectedText: Function
  extractCaptureSelection: Function
  capturePendingSelection: Function
  clearPendingCapture: Function
  resolveCaptureForSave: Function
  applyCachedAppearanceToToolbarHost: Function
  refreshToolbarEnabledFromStorage: Function
  preserveSelectionOnMouseDown: Function
  createToolbarIconButton: Function
  setToolbarIconButtonLabel: Function
  createIconActionButton: Function
  ensureToolbarHost: Function
  syncConfigurableToolbarLayout: Function
  setBusy: Function
  showStatus: Function
  openSavedCardPanel: Function
  clearEchoCollapseTimer: Function
  armEchoCollapseTimer: Function
  pauseEchoCollapseTimer: Function
  resumeEchoCollapseTimer: Function
  hasSavedRegionCardContent: Function
  hideCaptureEcho: Function
  showCaptureEcho: Function
  scheduleCaptureEchoAfterSave: Function
  handleCaptureEchoOpenClick: Function
  openRecallWithPrefill: Function
  handleFindWithSelectionClick: Function
  hideSavedFeedback: Function
  resetActionsView: Function
  openNotePanel: Function
  dismissNotePanelOnEscape: Function
  snapshotPendingSelectionRange: Function
  restorePendingSelectionRangeBestEffort: Function
  closeNotePanel: Function
  positionToolbar: Function
  repositionNoteToolbar: Function
  hideToolbar: Function
  emitSelectionGestureShownIfNeeded: Function
  emitSelectionGestureActionIfNeeded: Function
  maybeEmitSuppressedRecoveryAction: Function
  clearSuppressedRecoveryIfStaleOrChanged: Function
  showToolbarAt: Function
  scheduleHideToolbar: Function
  persistExcerptCapture: Function
  handleSaveClick: Function
  waitTwoAnimationFrames: Function
  handleRegionCaptureUndo: Function
  syncRegionConfirmSaveEnabled: Function
  hideRegionConfirmUi: Function
  resolveRegionConfirm: Function
  submitRegionConfirm: Function
  openRegionConfirmPanel: Function
  handleStartRegionCapture: Function
  clearPageSelection: Function
  handleShortcutSave: Function
  handleShortcutOpenNote: Function
  handleShowSelectionError: Function
  handleShowVoiceFeedback: Function
  handleRuntimeMessage: Function
  preemptStatusFeedbackForNewSelection: Function
  evaluateSelectionAndMaybeShow: Function
  suppressToolbarForDblclickGesture: Function
  isEventInsideToolbar: Function
  isStatusFeedbackLocked: Function
  handleScroll: Function
  handleMouseDownTracker: Function
  handleMouseUpTracker: Function
  handleMouseUp: Function
  handleDocumentMouseDown: Function
  handleKeyDown: Function
  handleSelectionChange: Function
  handleStorageChanged: Function
  getSelectionToolbarColorModePreference: Function
  getSelectionToolbarAccentPreference: Function
  connectKeepalivePort: Function
  handlePageHide: Function
  handlePageShow: Function
  readBootFlag: Function
  writeBootFlag: Function
  clearBootFlagIfOwned: Function
  installPageApi: Function
  uninstallPageApi: Function
  shouldBootThisInstance: Function
  teardown: Function
  registerListeners: Function
  bootSelectionToolbar: Function
  isSelectionToolbarBooted: Function
}

export const fns = {} as ToolbarFns
