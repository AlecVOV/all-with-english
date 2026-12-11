import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

/**
 * Who may do what (guests = students, no account; teachers/admins = Cognito
 * user pool groups, see auth/resource.ts):
 *
 * | Model      | guest                    | teachers                    | admins        |
 * |------------|--------------------------|-----------------------------|---------------|
 * | WordSet    | create, read, update     | everything                  | everything    |
 * | Word       | everything (*)           | everything                  | everything    |
 * | Classroom  | read (to look up a code) | everything on their own (†) | everything    |
 * | GameResult | create only              | read, delete their own (‡)  | read, delete  |
 * | Assignment | read                     | read; own: everything (†)   | everything    |
 *
 * (*) Editing a lesson replaces its words (delete old, create new), so guests
 *     keep delete on Word; only deleting a whole lesson needs a teacher.
 * (†) Classroom.owner is the teacher's Cognito `sub` (identityClaim('sub')).
 * (§) Classroom.leaderboard is a top-10 snapshot (JSON) the teacher's browser
 *     computes from results it may read and writes to the class; students
 *     read only that snapshot, never GameResult itself. Off unless the
 *     teacher turns showLeaderboard on.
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
    })
    .authorization((allow) => [
      allow.guest().to(['create', 'read', 'update']),
      allow.groups(['teachers', 'admins']),
    ]),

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
