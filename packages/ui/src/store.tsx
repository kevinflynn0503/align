/** Facade: the store lives in `store/` (32 §12.6). Import paths stay as they were. */
export * from "./store/index.js";
export { draftKeys } from "./store/ui.js";

export {
  useFrontDesk,
  useSuggestedRepositories,
  frontDeskDefaults,
  rankedRuntimes,
  recommendFrontDesk,
  usableRuntimes,
} from "./store/front-desk.js";
export { useDeskAgent, useDeskChat, type DeskChat } from "./store/desk-chat.js";
export { useProjectChannels } from "./store/project-channels.js";
export { useNotes, useNoteEditor, useProjectImages, materialImportError } from "./store/notes.js";
export { useContextRecords, useRepoFilePaths } from "./store/context-records.js";
export { useRunFile } from "./store/run-files.js";
export {
  useConversations,
  useConversationEditor,
  useConversationEvents,
  useConversationRuns,
  useConversationSources,
  conversationError,
  type ConversationInput,
  type ConversationSource,
  type ConversationTurnInput,
} from "./store/conversations.js";
export {
  useContentVersions,
  contentError,
  type ContentPreview,
  type ContentRef,
  type ContentVersion,
} from "./store/content-versions.js";
export {
  documentVersionError,
  useDocumentVersionTools,
  type DocumentRestoreReceipt,
} from "./store/document-version-tools.js";

export {
  useGitHistory,
  useGitCommitChanges,
  type CodeBranch,
  type CodeCommit,
  type CodeChange,
} from "./store/git.js";
export { useViewState, useViewScroll } from "./store/view-state.js";

export { useConversationResultComparison } from "./store/conversation-result-comparison.js";
export { useReviewVerification } from "./store/review-verification.js";
export { useSupervision } from "./store/supervision.js";
export {
  useConversationResults,
  type ConversationResult,
  type ConversationResultView,
} from "./store/conversation-results.js";

export { useGitBranchHistory } from "./store/git.js";
export { useProjectTemplates } from "./store/project-configuration.js";

export {
  useSkillCatalog,
  useSkillFile,
  useSkillEditorDraft,
  useRuntimeSkills,
  useSkillLibrary,
  useSkillLibraryActions,
} from "./store/actions/skills.js";

export {
  useAgentStates,
  useAgentState,
  useAgentHistory,
  useAgentUsageSummary,
  useAgentRunActions,
  agentRuntimeStatus,
  agentRelativeTime,
  agentReadError,
  agentWorkloadLabel,
  agentGroupRun,
  agentActivityWindow,
  type AgentState,
  type AgentGroup,
} from "./store/agents.js";

export {
  useOnboardingFlow,
  useOnboardingRunIds,
  flushOnboardingDrafts,
  onboardingError,
  historyToolName,
  useSetupStrip,
  ONBOARDING_STEP_ORDER,
  type OnboardingController,
  type OnboardingPlan,
} from "./store/onboarding.js";

export {
  useHostService,
  useHostServiceLog,
  hostServiceReason,
  hostServicePhase,
  filterHostServiceLog,
  usePlatformConnection,
} from "./store/host-service.js";

export { useProjectPeopleActions } from "./store/people.js";

export { workAssigneeOptions } from "./store/assignment-options.js";

export { useRuntimesQuery as useRuntimeInventory } from "./host/queries.js";
export { rel as formatRelativeTime, hm as formatClockTime } from "./host/vm.js";
