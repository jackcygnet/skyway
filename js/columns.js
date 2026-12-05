// Skyway app · the Sheet’s tabs and columns, for Export to Excel.
// Made from the brain’s Schema.gs by devtools/make-columns.mjs. Run that
// instead of editing this file.

/** Tabs this device has, in the Sheet’s order: [tab, [[column, type], …]]. */
export const SHEET_TABS = [
  ['Contacts', [
    ['id', 'id'], ['name', 'text'], ['sortName', 'text'], ['emails', 'list'], ['phone', 'text'], ['linkedIn', 'text'],
    ['orgId', 'ref'], ['title', 'text'], ['whatTheyDo', 'long'], ['howMet', 'long'], ['introducedById', 'ref'], ['schools', 'list'],
    ['city', 'text'], ['tier', 'enum'], ['cadence', 'text'], ['personalNotes', 'long'], ['tags', 'list'], ['birthday', 'text'],
    ['oneNoteLink', 'text'], ['photoFileId', 'text'], ['source', 'text'], ['lastContactAt', 'datetime'], ['nextDueAt', 'date'], ['deleted', 'bool'],
    ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Interactions', [
    ['id', 'id'], ['contactId', 'ref'], ['groupId', 'text'], ['occurredAt', 'datetime'], ['type', 'enum'], ['direction', 'enum'],
    ['source', 'text'], ['subject', 'text'], ['summary', 'long'], ['notes', 'long'], ['eventId', 'ref'], ['countsAsCheckIn', 'bool'],
    ['replyStatus', 'enum'], ['externalId', 'text'], ['threadId', 'text'], ['link', 'text'], ['backupPath', 'text'], ['voiceMemoFileId', 'text'],
    ['transcript', 'long'], ['aiSummary', 'long'], ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Tasks', [
    ['id', 'id'], ['contactId', 'ref'], ['title', 'text'], ['dueAt', 'date'], ['owner', 'enum'], ['status', 'enum'],
    ['source', 'text'], ['interactionId', 'ref'], ['notes', 'long'], ['doneAt', 'datetime'], ['deleted', 'bool'], ['createdAt', 'datetime'],
    ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Events', [
    ['id', 'id'], ['name', 'text'], ['startAt', 'datetime'], ['endAt', 'datetime'], ['location', 'text'], ['source', 'text'],
    ['calendarId', 'text'], ['externalId', 'text'], ['attendeeCount', 'number'], ['recurring', 'bool'], ['link', 'text'], ['notes', 'long'],
    ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Attendance', [
    ['id', 'id'], ['eventId', 'ref'], ['contactId', 'ref'], ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'],
    ['rev', 'number']
  ]],
  ['Organizations', [
    ['id', 'id'], ['name', 'text'], ['kind', 'enum'], ['city', 'text'], ['website', 'text'], ['notes', 'long'],
    ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Affiliations', [
    ['id', 'id'], ['contactId', 'ref'], ['orgId', 'ref'], ['title', 'text'], ['startDate', 'date'], ['endDate', 'date'],
    ['notes', 'long'], ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Reminders', [
    ['id', 'id'], ['contactId', 'ref'], ['taskId', 'ref'], ['kind', 'enum'], ['dueAt', 'date'], ['sentAt', 'datetime'],
    ['status', 'enum'], ['snoozeUntil', 'date'], ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['ReviewQueue', [
    ['id', 'id'], ['email', 'text'], ['displayName', 'text'], ['firstSeenAt', 'datetime'], ['lastSeenAt', 'datetime'], ['messageCount', 'number'],
    ['lastSubject', 'text'], ['source', 'text'], ['suggestedContactId', 'ref'], ['status', 'enum'], ['resolvedContactId', 'ref'], ['resolvedAt', 'datetime'],
    ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['PastHistory', [
    ['id', 'id'], ['contactId', 'ref'], ['occurredAt', 'datetime'], ['type', 'enum'], ['direction', 'enum'], ['source', 'text'],
    ['subject', 'text'], ['summary', 'long'], ['countsAsCheckIn', 'bool'], ['externalId', 'text'], ['threadId', 'text'], ['link', 'text'],
    ['status', 'enum'], ['deleted', 'bool'], ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Claude', [
    ['id', 'id'], ['kind', 'enum'], ['contactId', 'ref'], ['interactionId', 'ref'], ['status', 'enum'], ['requestedAt', 'datetime'],
    ['startedAt', 'datetime'], ['finishedAt', 'datetime'], ['runner', 'text'], ['model', 'text'], ['note', 'long'], ['summary', 'long'],
    ['suggestions', 'long'], ['added', 'text'], ['sourceText', 'long'], ['error', 'long'], ['attempts', 'number'], ['deleted', 'bool'],
    ['createdAt', 'datetime'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Recordings', [
    ['id', 'id'], ['fileName', 'text'], ['filePath', 'text'], ['textPath', 'text'], ['recordedAt', 'datetime'], ['durationSec', 'number'],
    ['status', 'enum'], ['progress', 'number'], ['etaAt', 'datetime'], ['voices', 'number'], ['speakers', 'long'], ['suggestedEventId', 'ref'],
    ['eventId', 'ref'], ['contactIds', 'list'], ['labels', 'long'], ['interactionIds', 'list'], ['learnedAt', 'datetime'], ['copiedAt', 'datetime'],
    ['engine', 'text'], ['lineCount', 'number'], ['error', 'long'], ['fileKey', 'text'], ['deleted', 'bool'], ['createdAt', 'datetime'],
    ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Filters', [
    ['id', 'id'], ['kind', 'enum'], ['value', 'text'], ['note', 'text'], ['deleted', 'bool'], ['createdAt', 'datetime'],
    ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Settings', [
    ['id', 'text'], ['value', 'text'], ['description', 'text'], ['updatedAt', 'datetime'], ['rev', 'number']
  ]],
  ['Health', [
    ['id', 'text'], ['status', 'enum'], ['lastCheckInAt', 'datetime'], ['lastOkAt', 'datetime'], ['lastError', 'long'], ['details', 'long'],
    ['updatedAt', 'datetime'], ['rev', 'number']
  ]]
];

/** Rows of the Settings tab, in the Sheet’s order. */
export const SETTING_KEYS = [
  'reminderAddress', 'remindersOn', 'reminderHour', 'remindersPerDay', 'taskReminders',
  'cadence.Inner circle', 'cadence.Core', 'cadence.Network', 'cadence.On file', 'overdueNudgeDays',
  'replyOwedDays', 'briefingsEnabled', 'briefingHour', 'historyYears', 'largeEventSize',
  'recurringEventsCount', 'gmailOn', 'skipBulk', 'overrideLabel', 'replyWords',
  'myAddresses', 'outlookOn', 'directOnly', 'calendarNames', 'emailCopies',
  'healthQuietDays', 'weeklyBackup', 'brainUrl', 'appUrl', 'notDuplicates',
  'claudeOn', 'claudeModel', 'claudeOffer', 'recordingsOn', 'recordingsVoiceReset'
];
