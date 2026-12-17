import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

/**
 * Who may do what. Guests = students without an account (identity pool,
 * unauthenticated). Editors = anyone signed in with an email code (user pool,
 * self sign-up, no group). Teachers/admins = user pool groups, given by an
 * admin (see auth/resource.ts). A signed-in editor's device calls the game
 * models through the identity pool's *authenticated* role, which gets the
 * same rights as a guest ("guest+" below), and the lesson mutations as a
 * user pool user.
 *
 * | Model          | guest+                  | editor (no group)       | teachers                    | admins       |
 * |----------------|-------------------------|-------------------------|-----------------------------|--------------|
 * | WordSet        | read                    | read                    | read                        | read, delete |
 * |  (writes)      | -                       | createLesson (pending, ≤5), saveLesson (own pending/rejected; else a suggestion) | + review/restore/setFolder (own folders)/deleteLesson/reviewSuggestion | same, any folder |
 * | Word (legacy)  | read                    | read                    | read                        | everything   |
 * | WordSetRevision| read (no email/sub)     | read (no email/sub)     | read                        | read         |
 * | Folder         | read                    | read                    | everything but classIds (◊) | same         |
 * |  (classIds)    | read                    | read                    | setFolderClasses: own classes (◊◊) | any class |
 * | Classroom      | read (to look up a code)| read                    | create; own: rest (†)       | everything   |
 * |  (ownerEmail)  | -                       | -                       | read; own: rest             | everything   |
 * | GameResult     | create only             | -                       | read, delete their own (‡)  | read, delete |
 * | Assignment     | read                    | read                    | read, create; own: rest (†) | everything   |
 * | Battle         | read (+ subscribe)      | read                    | create; own: rest (†)       | everything   |
 * | BattlePlayer   | create, read, update    | -                       | read, delete                | read, delete |
 * | ChainMatch     | create, read, update    | -                       | everything (∆)              | everything   |
 * | UserProfile    | -                       | own only (Ω)            | own only                    | own only     |
 * | ClassMember    | -                       | own (Ω)                 | read rows of own classes    | read         |
 *
 * (L) Lessons are written only through the custom mutations below, never by
 *     model create/update: each one writes the lesson and a WordSetRevision
 *     (who, when, full before/after snapshot) in ONE DynamoDB transaction,
 *     so no client can change a lesson without leaving a trace. The word
 *     list lives in WordSet.items (JSON); lessons saved before round 8 keep
 *     their Word rows until they are saved again (or migrated). Making or
 *     editing a lesson needs an email sign-in (AppSync custom resolvers
 *     cannot be called by identity-pool guests). Lessons made by
 *     editors start "pending" and are shown in the main
 *     lists only once a teacher approves them; a missing status = approved
 *     (every lesson from before round 8).
 *     A revision's editor email and sub are readable by teachers/admins only.
 *     (audit D2) Deleting is deleteLesson: status "deleted" + a "delete"
 *     revision, so it can be undone from the history (restoreLesson).
 *     Teachers lost the plain deleteWordSet (and every write on Word), which
 *     left no trace; admins keep them for a real clean-up.
 * (◊) Folder: one level only (folder → lessons). Filing a lesson goes
 *     through setLessonFolder (teachers/admins). Deleting a folder first
 *     takes its lessons out; a lesson pointing to a missing folder counts as
 *     unfiled.
 * (◊◊) Folder.classIds (round 9): the classes a folder is for. Empty or
 *     missing = a community folder everyone sees; otherwise only students who
 *     joined one of those classes (their device profile) see it, and the
 *     teachers of those classes. Set only through setFolderClasses (field
 *     rules keep createFolder/updateFolder from touching it): a teacher may
 *     add or remove only their own classes (Classroom.owner == sub), and
 *     classes of other teachers already on the folder stay; an admin sets
 *     any list. Classes that no longer exist are dropped on the next change.
 *     NOT A SECRET: guests can still read every Folder, WordSet and Word
 *     through the API. Hiding a class folder from other students is done by
 *     the app (app/utils/folderAccess.ts), to keep the home page tidy.
 * (†) owner is the teacher's Cognito `sub`. Only teachers may create (since
 *     sign-up is open, the owner rule no longer grants create: anyone signed
 *     in could otherwise make a class); the app sends its own sub as owner.
 * (§) Classroom.leaderboard is a top-10 snapshot (JSON) the teacher's browser
 *     computes from results it may read and writes to the class; students
 *     read only that snapshot, never GameResult itself. Off unless the
 *     teacher turns showLeaderboard on.
 * (¶) Live class battle: the teacher's screen owns the Battle row and moves it
 *     from question to question; students' devices subscribe to it and keep
 *     their own BattlePlayer row (score). Battle.questions holds meanings and
 *     a SHA-256 of each answer, never the English word itself. Like
 *     GameResult, a guest could tamper with any player row: it is a game.
 * (∆) Online word chain (nối từ PK) between two players, no account needed.
 *     Both devices check every move with the same rules and word list
 *     (app/utils/wordChain.ts) and reject an invalid one. Writes are
 *     conditional on turnNo, so a missed turn is penalised once even if both
 *     devices notice it. Teachers may play too, and may delete rooms.
 * (‡) GameResult.teacher is copied from the class's owner when a student
 *     saves a round, so each teacher reads only their classes' results.
 *     A guest can write any value there: at worst someone adds fake results
 *     to a class; nobody can read results without a teacher account.
 * (Ω) Profile on an account: the device profile (v2 JSON, see
 *     app/utils/profile.ts) saved by its owner. ClassMember: a signed-in
 *     student's row per class, so the class's teacher sees who has an
 *     account (teacher = the class owner's sub, copied like GameResult).
 *
 * Rows are not scoped per student device: there is no per-guest identity
 * that Amplify owner rules can use.
 */
const schema = a.schema({
  WordSet: a
    .model({
      title: a.string().required(),
      wordCount: a.integer().default(0),
      words: a.hasMany('Word', 'wordSetId'),
      /** optional (◊): the folder the lesson is filed in */
      folderId: a.id(),
      folder: a.belongsTo('Folder', 'folderId'),
      /** (L) the words: [{ id, term, meaning }]; null on lessons not saved since round 8 (their Word rows) */
      items: a.json(),
      /** (L) bumps on every save; writes are conditional on it */
      version: a.integer(),
      /** (L) pending | approved | rejected | deleted (D2); null = approved */
      status: a.string(),
      createdByName: a.string(),
      createdBySub: a.string(),
      rejectReason: a.string(),
      reviewedByName: a.string(),
      reviewedAt: a.datetime(),
      /** (audit 1.7) an editor's change waiting for a teacher: the "suggest" revision's id (the words above stay live) */
      suggestionId: a.id(),
      suggestedByName: a.string(),
      suggestedAt: a.datetime(),
    })
    // (audit 1.6) createLesson counts an editor's pending lessons with a Query (at most 5 at a time)
    .secondaryIndexes((index) => [index('createdBySub').queryField('lessonsByCreator')])
    .authorization((allow) => [
      allow.guest().to(['read']), allow.authenticated('identityPool').to(['read']),
      allow.authenticated().to(['read']),
      allow.groups(['teachers']).to(['read']),
      allow.groups(['admins']).to(['read', 'delete']),
    ]),

  /** (L) One saved change of a lesson, with the whole lesson before and after. */
  WordSetRevision: a
    .model({
      wordSetId: a.id().required(),
      /** when (the index sorts a lesson's history by it) */
      at: a.datetime().required(),
      /** create | edit | approve | reject | restore | delete | suggest | discard */
      action: a.string().required(),
      /** the lesson's version after this change */
      version: a.integer(),
      editorName: a.string(),
      editorSub: a.string().authorization((allow) => [allow.groups(['teachers', 'admins'])]),
      editorEmail: a.string().authorization((allow) => [allow.groups(['teachers', 'admins'])]),
      /** e.g. "+3 từ, −1 từ, sửa 2 nghĩa" */
      summary: a.string(),
      /** { title, items, status, folderId } */
      before: a.json(),
      after: a.json(),
    })
    .secondaryIndexes((index) => [index('wordSetId').sortKeys(['at']).queryField('revisionsByWordSet')])
    .authorization((allow) => [
      allow.guest().to(['read']), allow.authenticated('identityPool').to(['read']),
      allow.authenticated().to(['read']),
      allow.groups(['teachers', 'admins']).to(['read']),
    ]),

  /** A folder of lessons on the home page, e.g. "Từ vựng lớp 9" (◊). */
  Folder: a
    .model({
      title: a.string().required(),
      /** position on the home page, smallest first */
      order: a.integer().default(0),
      description: a.string(),
      /** optional colour role for the card: info | success | warm | accent | danger */
      color: a.string(),
      /** (◊◊) classes this folder is for; empty/missing = community. Written by setFolderClasses only. */
      classIds: a
        .id()
        .array()
        .authorization((allow) => [
          allow.guest().to(['read']), allow.authenticated('identityPool').to(['read']),
          allow.authenticated().to(['read']),
          // 'delete' is needed for deleteFolder (Amplify refuses to delete a row with a field the caller may not
          // delete); it also lets updateFolder set the list to null, i.e. back to community (◊◊).
          // (audit 1.4) only the folder's owner and admins
          allow.ownerDefinedIn('owner').identityClaim('sub').to(['read', 'delete']),
          allow.group('admins'),
        ]),
      /**
       * (audit 1.4) the teacher who made the folder (Cognito sub). Folders from
       * before have none: only admins change them until an admin gives them to
       * a teacher. Only admins change it.
       */
      owner: a
        .string()
        .authorization((allow) => [
          allow.guest().to(['read']), allow.authenticated('identityPool').to(['read']),
          allow.authenticated().to(['read']),
          allow.groups(['teachers']).to(['create']),
          allow.ownerDefinedIn('owner').identityClaim('sub').to(['read', 'delete']),
          allow.group('admins'),
        ]),
      /** (audit 1.4) the owner's email, for admins: owner and admins only */
      ownerEmail: a
        .string()
        .authorization((allow) => [
          allow.groups(['teachers']).to(['create']),
          allow.ownerDefinedIn('owner').identityClaim('sub').to(['read', 'delete']),
          allow.group('admins'),
        ]),
      wordSets: a.hasMany('WordSet', 'folderId'),
    })
    .authorization((allow) => [
      allow.guest().to(['read']), allow.authenticated('identityPool').to(['read']),
      allow.authenticated().to(['read']),
      // (audit 1.4) teachers make folders; each changes only their own; admins every folder
      allow.groups(['teachers']).to(['create']),
      allow.ownerDefinedIn('owner').identityClaim('sub').to(['read', 'update', 'delete']),
      allow.group('admins'),
    ]),

  Word: a
    .model({
      wordSetId: a.id().required(),
      wordSet: a.belongsTo('WordSet', 'wordSetId'),
      term: a.string().required(),
      meaning: a.string().required(),
      /** (round 11) part of speech, optional; lessons keep theirs in WordSet.items[].pos */
      pos: a.string(),
      order: a.integer().required(),
    })
    .authorization((allow) => [
      allow.guest().to(['read']), allow.authenticated('identityPool').to(['read']),
      allow.authenticated().to(['read']),
      // (audit D2) nothing writes Word rows since round 8; teachers deleting them left no trace
      allow.groups(['teachers']).to(['read']),
      allow.group('admins'),
    ]),

  Classroom: a
    .model({
      name: a.string().required(),
      /** short join code students type, e.g. "K7B2QX" */
      code: a.string().required(),
      owner: a.string(),
      /**
       * (round 9) the teacher's email, so an admin can tell whose class it is.
       * Staff only: guests cannot read it. The app fills it in (creating a
       * class, or when its teacher opens /teacher).
       */
      ownerEmail: a.string().authorization((allow) => [
        // (audit 1.4) no longer readable by every teacher: the class owner and admins
        allow.groups(['teachers']).to(['create']),
        allow.owner().identityClaim('sub'),
        allow.group('admins'),
      ]),
      /** show the class's top 10 to students (§); off by default */
      showLeaderboard: a.boolean(),
      /** [{ name, points, rounds }], best first (§) */
      leaderboard: a.json(),
      leaderboardAt: a.datetime(),
    })
    // (audit C2) look a typed code up with a Query, not a scan of every class
    .secondaryIndexes((index) => [index('code').queryField('classroomsByCode')])
    .authorization((allow) => [
      // (audit 1.4) no 'listen' (would stream every new class code); listClassrooms is refused to players by the model guard
      allow.guest().to(['get', 'list']), allow.authenticated('identityPool').to(['get', 'list']),
      // (audit 1.4) a teacher reads their own classes only (no more allow.authenticated() read of every class)
      allow.groups(['teachers']).to(['create']),
      allow.owner().identityClaim('sub').to(['read', 'update', 'delete']),
      allow.group('admins'),
    ]),

  /** A lesson a teacher gives a class, with an optional due date. */
  Assignment: a
    .model({
      classId: a.id().required(),
      wordSetId: a.id().required(),
      /** the lesson's title when it was given (shown even if renamed later) */
      title: a.string().required(),
      /** YYYY-MM-DD, optional */
      dueDate: a.date(),
      note: a.string(),
      owner: a.string(),
    })
    // (audit 1.4) a class's assignments with a Query; listAssignments is refused to players by the model guard
    .secondaryIndexes((index) => [index('classId').queryField('assignmentsByClass')])
    .authorization((allow) => [
      allow.guest().to(['get', 'list']), allow.authenticated('identityPool').to(['get', 'list']),
      // (audit 1.4) a teacher reads their own assignments only
      allow.groups(['teachers']).to(['create']),
      allow.owner().identityClaim('sub').to(['read', 'update', 'delete']),
      allow.group('admins'),
    ]),

  /** A live class battle (¶): the room students join by code. */
  Battle: a
    .model({
      code: a.string().required(),
      wordSetId: a.id().required(),
      title: a.string().required(),
      classId: a.id(),
      /** lobby | question | reveal | ended */
      status: a.string().required(),
      questionIndex: a.integer().required(),
      questionCount: a.integer().required(),
      /** seconds to answer each question */
      seconds: a.integer().required(),
      /** [{ meaning, pattern, hash }] — no English words (¶) */
      questions: a.json().required(),
      /** the shared boss's health, set when the battle starts */
      bossHp: a.integer(),
      owner: a.string(),
      /** (audit C3) epoch seconds: DynamoDB TTL deletes the room some time after (rows from older apps have none) */
      expiresAt: a.timestamp(),
    })
    // (audit C2) find a room by its code with a Query, not a scan
    .secondaryIndexes((index) => [index('code').queryField('battlesByCode')])
    .authorization((allow) => [
      // the model guard limits players to one room by code / one battle's subscription (amplify/data/guards)
      allow.guest().to(['get', 'list', 'listen']), allow.authenticated('identityPool').to(['get', 'list', 'listen']),
      // (audit 1.4) a teacher reads their own battles only
      allow.groups(['teachers']).to(['create']),
      allow.owner().identityClaim('sub').to(['read', 'update', 'delete']),
      allow.group('admins'),
    ]),

  /** One student in a battle (¶). */
  BattlePlayer: a
    .model({
      battleId: a.id().required(),
      name: a.string().required(),
      score: a.integer().required(),
      /** correct answers = damage dealt to the boss */
      hits: a.integer().required(),
      /** index of the last question answered, -1 before the first */
      answeredIndex: a.integer().required(),
      lastCorrect: a.boolean(),
      /** points the last answer earned */
      lastPoints: a.integer(),
      /** (audit C3) epoch seconds: DynamoDB TTL deletes the row some time after */
      expiresAt: a.timestamp(),
    })
    // (audit C1) a battle's players with a Query on battleId, not a scan of every battle's players
    .secondaryIndexes((index) => [index('battleId').queryField('playersByBattle')])
    .authorization((allow) => [
      // writes and subscriptions are checked by the model guard and the player guard (amplify/data/guards)
      allow.guest().to(['create', 'update', 'get', 'list', 'listen']), allow.authenticated('identityPool').to(['create', 'update', 'get', 'list', 'listen']),
      allow.groups(['teachers', 'admins']).to(['read', 'delete']),
    ]),

  /** An online word-chain duel (∆): the room two players share by code. */
  ChainMatch: a
    .model({
      code: a.string().required(),
      nameA: a.string().required(),
      nameB: a.string(),
      /** waiting | playing | ended */
      status: a.string().required(),
      /** [{ word, by, points, lesson }] */
      chain: a.json().required(),
      /** 'A' | 'B' */
      turn: a.string().required(),
      /** bumps on every move or penalty; writes are conditional on it */
      turnNo: a.integer().required(),
      /** when the player to move runs out of time */
      deadline: a.datetime(),
      heartsA: a.integer().required(),
      heartsB: a.integer().required(),
      scoreA: a.integer().required(),
      scoreB: a.integer().required(),
      seconds: a.integer().required(),
      /** the lesson whose words score double (both sides load it) */
      wordSetId: a.id(),
      /** 'A' | 'B' */
      winner: a.string(),
      /** (audit C3) epoch seconds: DynamoDB TTL deletes the room some time after */
      expiresAt: a.timestamp(),
    })
    // (audit C2) find a room by its code with a Query, not a scan
    .secondaryIndexes((index) => [index('code').queryField('chainMatchesByCode')])
    .authorization((allow) => [
      // writes and subscriptions are checked by the model guard (amplify/data/guards)
      allow.guest().to(['create', 'update', 'get', 'list', 'listen']), allow.authenticated('identityPool').to(['create', 'update', 'get', 'list', 'listen']),
      allow.groups(['teachers', 'admins']),
    ]),

  GameResult: a
    .model({
      wordSetId: a.id().required(),
      classId: a.id(),
      /** owner (Cognito sub) of the class, null when no class code was given */
      teacher: a.string(),
      /** typed by the student, not verified */
      studentName: a.string().required(),
      rule: a.string().required(),
      style: a.string().required(),
      speed: a.string().required(),
      points: a.integer().required(),
      cleared: a.integer().required(),
      misses: a.integer().required(),
      seconds: a.integer().required(),
      completed: a.boolean().required(),
      missedWordIds: a.string().array(),
      /** (audit 1.3) epoch seconds, about 90 days after the round; DynamoDB TTL deletes the row (checked by the model guard) */
      expiresAt: a.timestamp(),
    })
    // (audit C4) a teacher reads their classes' results with a Query on teacher, not a scan of every result
    .secondaryIndexes((index) => [index('teacher').queryField('resultsByTeacher')])
    .authorization((allow) => [
      allow.guest().to(['create']), allow.authenticated('identityPool').to(['create']),
      allow.ownerDefinedIn('teacher').identityClaim('sub').to(['read', 'delete']),
      allow.group('admins').to(['read', 'delete']),
    ]),

  /** (Ω) A signed-in user's device profile, to carry it to another device. */
  UserProfile: a
    .model({
      /** the profile JSON (app/utils/profile.ts, with its own version number) */
      profile: a.json().required(),
      owner: a.string(),
    })
    .authorization((allow) => [allow.owner().identityClaim('sub')]),

  /** (Ω) "This student has an account" for the class's teacher. */
  ClassMember: a
    .model({
      classId: a.id().required(),
      /** the class owner's sub (copied from the class) */
      teacher: a.string(),
      name: a.string().required(),
      owner: a.string(),
    })
    .authorization((allow) => [
      allow.owner().identityClaim('sub'),
      allow.ownerDefinedIn('teacher').identityClaim('sub').to(['read']),
      allow.group('admins').to(['read']),
    ]),

  // ---------- (L) lesson writes: lesson + revision in one transaction ----------

  /** Signed in (email code): a new lesson, "pending" unless a teacher/admin makes it. */
  createLesson: a
    .mutation()
    .arguments({
      id: a.id().required(),
      title: a.string().required(),
      items: a.json().required(),
      folderId: a.id(),
      creatorName: a.string(),
    })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.authenticated(), allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadFolders.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/countPending.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/createLesson.js' }),
    ]),

  /** Signed in (email code): change a lesson's title and words. */
  saveLesson: a
    .mutation()
    .arguments({
      id: a.id().required(),
      title: a.string().required(),
      items: a.json().required(),
      expectedVersion: a.integer().required(),
      editorName: a.string(),
    })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.authenticated(), allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadLesson.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/saveLesson.js' }),
    ]),

  /** Teachers/admins: approve (optionally into a folder) or reject with a reason. */
  reviewLesson: a
    .mutation()
    .arguments({
      id: a.id().required(),
      decision: a.string().required(),
      reason: a.string(),
      folderId: a.id(),
      reviewerName: a.string(),
    })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadLesson.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadFolders.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/reviewLesson.js' }),
    ]),

  /** Teachers/admins: put a lesson back as it was after a given revision (itself a new revision). */
  restoreLesson: a
    .mutation()
    .arguments({
      id: a.id().required(),
      revisionId: a.id().required(),
      expectedVersion: a.integer().required(),
      editorName: a.string(),
    })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadRevision.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/restoreLesson.js' }),
    ]),

  /** (audit 1.7) Teachers/admins: apply an editor's suggestion to the lesson, or drop it. */
  reviewSuggestion: a
    .mutation()
    .arguments({
      id: a.id().required(),
      revisionId: a.id().required(),
      decision: a.string().required(),
      expectedVersion: a.integer().required(),
      reviewerName: a.string(),
    })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadRevision.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/reviewSuggestion.js' }),
    ]),

  /**
   * (audit D2) Teachers/admins: delete a lesson so that it can come back.
   * Status "deleted" + a "delete" revision in one transaction; undone with
   * restoreLesson. Conditional on the version read in step 1.
   */
  deleteLesson: a
    .mutation()
    .arguments({ id: a.id().required(), editorName: a.string() })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadLesson.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/deleteLesson.js' }),
    ]),

  /** Teachers/admins: file a lesson in a folder (null: take it out). Not a content change: no revision. */
  setLessonFolder: a
    .mutation()
    .arguments({ id: a.id().required(), folderId: a.id() })
    .returns(a.ref('WordSet'))
    .authorization((allow) => [allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadLesson.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/loadFolders.js' }),
      a.handler.custom({ dataSource: 'LessonTxDataSource', entry: './lessons/setLessonFolder.js' }),
    ]),

  // ---------- (◊◊) which classes a folder is for ----------

  /**
   * Teachers/admins: the classes a folder is for (empty list: community).
   * A teacher's list is about their own classes only; the other teachers'
   * classes on the folder are kept. Conditional on the list read in step 1.
   */
  setFolderClasses: a
    .mutation()
    .arguments({ folderId: a.id().required(), classIds: a.id().array().required() })
    .returns(a.ref('Folder'))
    .authorization((allow) => [allow.groups(['teachers', 'admins'])])
    .handler([
      a.handler.custom({ dataSource: 'FolderClassesDataSource', entry: './folders/loadFolder.js' }),
      a.handler.custom({ dataSource: 'FolderClassesDataSource', entry: './folders/loadFolderClasses.js' }),
      a.handler.custom({ dataSource: 'FolderClassesDataSource', entry: './folders/setFolderClasses.js' }),
    ]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'identityPool',
  },
});
