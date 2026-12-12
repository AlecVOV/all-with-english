import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

/**
 * Who may do what (guests = students, no account; teachers/admins = Cognito
 * user pool groups, see auth/resource.ts):
 *
 * | Model      | guest                    | teachers                    | admins        |
 * |------------|--------------------------|-----------------------------|---------------|
 * | WordSet    | create, read, update     | everything                  | everything    |
 * | Folder     | read                     | everything (◊)              | everything    |
 * | Word       | everything (*)           | everything                  | everything    |
 * | Classroom  | read (to look up a code) | everything on their own (†) | everything    |
 * | GameResult | create only              | read, delete their own (‡)  | read, delete  |
 * | Assignment | read                     | read; own: everything (†)   | everything    |
 * | Battle     | read (+ subscribe)       | own: everything (†)         | everything    |
 * | BattlePlayer | create, read, update   | read, delete                | read, delete  |
 * | ChainMatch | create, read, update     | everything (∆)              | everything    |
 *
 * (◊) Folder: one level only (folder → lessons, no folder in a folder). A
 *     lesson joins a folder through WordSet.folderId, an optional field, so
 *     lessons saved before folders existed simply have none ("Chưa xếp thư
 *     mục"). Putting a lesson in a folder is a WordSet update, so guests may
 *     do it too (same rule as editing a lesson). Deleting a folder first
 *     sets folderId to null on its lessons (the app does it), never deletes
 *     a lesson; a lesson pointing to a missing folder counts as unfiled.
 * (*) Editing a lesson replaces its words (delete old, create new), so guests
 *     keep delete on Word; only deleting a whole lesson needs a teacher.
 * (†) Classroom.owner is the teacher's Cognito `sub` (identityClaim('sub')).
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
 *     devices notice it. Teachers may play too (signed-in devices call as
 *     userPool), and may delete rooms. Like Battle: no PITR, it is a game.
 * (‡) GameResult.teacher is copied from the class's owner when a student
 *     saves a round, so each teacher reads only their classes' results.
 *     A guest can write any value there (guest rules do not check owner
 *     fields): at worst someone adds fake results to a class; nobody can
 *     read results without a teacher account.
 *
 * Guests use the identity pool (default mode); signed-in teachers call with
 * authMode 'userPool'. Rows are not scoped per student device: there is no
 * per-guest identity that Amplify owner rules can use.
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
    })
    .authorization((allow) => [
      allow.guest().to(['create', 'read', 'update']),
      allow.groups(['teachers', 'admins']),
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
      wordSets: a.hasMany('WordSet', 'folderId'),
    })
    .authorization((allow) => [allow.guest().to(['read']), allow.groups(['teachers', 'admins'])]),

  Word: a
    .model({
      wordSetId: a.id().required(),
      wordSet: a.belongsTo('WordSet', 'wordSetId'),
      term: a.string().required(),
      meaning: a.string().required(),
      order: a.integer().required(),
    })
    .authorization((allow) => [allow.guest(), allow.groups(['teachers', 'admins'])]),

  Classroom: a
    .model({
      name: a.string().required(),
      /** short join code students type, e.g. "K7B2QX" */
      code: a.string().required(),
      owner: a.string(),
      /** show the class's top 10 to students (§); off by default */
      showLeaderboard: a.boolean(),
      /** [{ name, points, rounds }], best first (§) */
      leaderboard: a.json(),
      leaderboardAt: a.datetime(),
    })
    .authorization((allow) => [
      allow.guest().to(['read']),
      allow.owner().identityClaim('sub'),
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
    .authorization((allow) => [
      allow.guest().to(['read']),
      allow.groups(['teachers']).to(['read']),
      allow.owner().identityClaim('sub'),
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
    })
    .authorization((allow) => [allow.guest().to(['read']), allow.owner().identityClaim('sub'), allow.group('admins')]),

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
    })
    .authorization((allow) => [
      allow.guest().to(['create', 'read', 'update']),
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
    })
    .authorization((allow) => [allow.guest().to(['create', 'read', 'update']), allow.groups(['teachers', 'admins'])]),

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
    })
    .authorization((allow) => [
      allow.guest().to(['create']),
      allow.ownerDefinedIn('teacher').identityClaim('sub').to(['read', 'delete']),
      allow.group('admins').to(['read', 'delete']),
    ]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'identityPool',
  },
});
