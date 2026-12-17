import { defineBackend } from '@aws-amplify/backend';
import { Fn, Stack } from 'aws-cdk-lib';
import { Table } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { CfnFunctionConfiguration, CfnResolver } from 'aws-cdk-lib/aws-appsync';
import { readFileSync } from 'node:fs';
import { auth } from './auth/resource';
import { data } from './data/resource';

const backend = defineBackend({
  auth,
  data,
});

// Explicitly enable unauthenticated (guest) identities so students never
// need to sign in — identityId is used as the anonymous owner of their data.
const { cfnIdentityPool, cfnUserPool } = backend.auth.resources.cfnResources;
cfnIdentityPool.allowUnauthenticatedIdentities = true;

// Round 8: sign-up is open, so anyone can sign in with an email code to edit
// lessons. A new account is in no group: teachers/admins are still given
// their group by an admin (DEPLOY.md). Updated in place, the user pool is not
// replaced.
cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: false };
// (audit 1.6) the user pool cannot be deleted by mistake (a stack change that
// would replace or remove it fails instead of deleting every account).
// Only for the live backend (Amplify branch "main"): a sandbox or a test branch
// must stay deletable (`npx ampx sandbox delete`). Amplify puts these context
// values on the app: type "branch"/"sandbox", name = the branch (or sandbox id).
const backendType = backend.stack.node.tryGetContext('amplify-backend-type');
const backendName = backend.stack.node.tryGetContext('amplify-backend-name');
cfnUserPool.deletionProtection = backendType === 'branch' && backendName === 'main' ? 'ACTIVE' : 'INACTIVE';

// Sign-in codes go out through Amazon SES (Cognito's own sender allows only a
// few emails a day), from the chilonthon.com domain verified in this account
// and region. Set here because Amplify's `senders.email` points SES at the
// sender address, which is not a verified identity on its own.
const authStack = Stack.of(cfnUserPool);
cfnUserPool.emailConfiguration = {
  emailSendingAccount: 'DEVELOPER',
  from: 'Word Rain <no-reply@chilonthon.com>',
  sourceArn: authStack.formatArn({ service: 'ses', resource: 'identity', resourceName: 'chilonthon.com' }),
};

// Point-in-time recovery: continuous backups for the last 35 days, so a bad
// edit or delete by any guest can be undone (restore steps: DEPLOY.md). Billed
// per GB of table size — these tables hold a few KB, so it costs ~nothing.
// The tables are Amplify's custom AmplifyDynamoDBTable resource, not plain
// CfnTables, hence amplifyDynamoDbTables (keyed by model name).
const { amplifyDynamoDbTables } = backend.data.resources.cfnResources;
// Battle / BattlePlayer / ChainMatch are throwaway game rooms: no PITR.
for (const model of ['WordSet', 'Word', 'Folder', 'WordSetRevision', 'UserProfile', 'Classroom', 'GameResult', 'Assignment']) {
  amplifyDynamoDbTables[model].pointInTimeRecoveryEnabled = true;
}
// (audit C3) ...and DynamoDB deletes them by itself, free of charge, some time
// after their expiresAt (epoch seconds the app sets when it makes the row,
// app/utils/rooms.ts). Rows without expiresAt (older apps) are kept.
for (const model of ['Battle', 'BattlePlayer', 'ChainMatch', 'GameResult']) {
  amplifyDynamoDbTables[model].timeToLiveAttribute = { attributeName: 'expiresAt', enabled: true };
}

// ---------- lesson writes (data/resource.ts, note L) ----------
// One DynamoDB data source on the WordSet table that may also write the
// WordSetRevision table, so a lesson and its revision are saved in a single
// TransactWriteItems. The resolvers (data/lessons/*.js) name the tables from
// the API id Amplify puts in ctx.stash (Gen 2 tables: <Model>-<apiId>-NONE).
const { tables } = backend.data.resources;
const lessonTx = backend.data.addDynamoDbDataSource('LessonTxDataSource', tables['WordSet']);
tables['WordSetRevision'].grantReadWriteData(lessonTx);
// (audit 1.4) lessons are filed only in folders the teacher owns: the lesson resolvers read Folder
tables['Folder'].grantReadData(lessonTx);
// (audit 1.6) an editor's hourly save count: rows owned by "__quota__" in UserProfile, deleted by TTL
tables['UserProfile'].grantReadWriteData(lessonTx);
amplifyDynamoDbTables['UserProfile'].timeToLiveAttribute = { attributeName: 'expiresAt', enabled: true };
// (audit 1.6) countPending.js counts an editor's pending lessons through this index of
// WordSet: a data source on a table is given the table, not its indexes ("not
// authorized to perform dynamodb:Query on …/index/wordSetsByCreatedBySub", every
// createLesson refused; found by the audit sandbox).
lessonTx.grantPrincipal.addToPrincipalPolicy(
  new PolicyStatement({ actions: ['dynamodb:Query'], resources: [`${tables['WordSet'].tableArn}/index/wordSetsByCreatedBySub`] }),
);

// ---------- which classes a folder is for (data/resource.ts, note ◊◊) ----------
// setFolderClasses writes the Folder table and reads Classroom (who owns each class).
const folderClasses = backend.data.addDynamoDbDataSource('FolderClassesDataSource', tables['Folder']);
tables['Classroom'].grantReadData(folderClasses);

// the schema's functions refer to the data sources by name only: create them first
const customSources = new Map([
  ['LessonTxDataSource', lessonTx],
  ['FolderClassesDataSource', folderClasses],
]);
for (const child of backend.data.node.findAll()) {
  if (!(child instanceof CfnFunctionConfiguration)) continue;
  const source = customSources.get(child.dataSourceName);
  if (source) child.node.addDependency(source);
}

// ---------- (audit 1.2–1.5) server-side checks in front of the game models ----------
// Guests reach AppSync through the identity pool, and Amplify does not let them
// call custom resolvers. So the checks are APPSYNC_JS functions put FIRST in
// the pipeline of Amplify's own model resolvers (data/guards/*.js): AppSync
// runs them before Amplify's auth and write steps, whatever the client.
const guardCode = (file: string) => readFileSync(new URL(`./data/guards/${file}`, import.meta.url), 'utf8');
const dataStack = Stack.of(lessonTx);
const apiId = backend.data.resources.graphqlApi.apiId;
// The guards' tables are named, not referenced: a data source on tables['BattlePlayer']
// takes the table from the BattlePlayer nested stack, while that stack's
// resolvers take the guard's function id from this one. CloudFormation refuses
// that loop ("Circular dependency", found by the audit sandbox; a local synth
// does not see it). Gen 2 tables are <Model>-<apiId>-NONE, as in the lesson resolvers.
const tableByName = (model: string) =>
  Table.fromTableName(dataStack, `${model}GuardTable`, Fn.join('', [`${model}-`, apiId, '-NONE']));
const guardSources = {
  none: backend.data.addNoneDataSource('GuardDataSource'),
  player: backend.data.addDynamoDbDataSource('PlayerGuardDataSource', tableByName('BattlePlayer')),
  result: backend.data.addDynamoDbDataSource('ResultGuardDataSource', tableByName('Classroom')),
};
const guardFn = (name: string, source: keyof typeof guardSources, file: string) => {
  const ds = guardSources[source];
  const fn = new CfnFunctionConfiguration(dataStack, name, {
    apiId,
    name,
    dataSourceName: ds.name,
    runtime: { name: 'APPSYNC_JS', runtimeVersion: '1.0.0' },
    code: guardCode(file),
  });
  fn.node.addDependency(ds);
  return fn;
};
const modelGuard = guardFn('ModelGuard', 'none', 'modelGuard.js');
const playerGuard = guardFn('PlayerGuard', 'player', 'playerGuard.js');
const resultGuard = guardFn('ResultGuard', 'result', 'resultGuard.js');

/** "Type.field" → the guards that run first, in order */
const GUARDED: Record<string, CfnFunctionConfiguration[]> = {
  'Mutation.createBattle': [modelGuard],
  'Mutation.createBattlePlayer': [modelGuard],
  'Mutation.updateBattlePlayer': [modelGuard, playerGuard],
  'Mutation.createChainMatch': [modelGuard],
  'Mutation.updateChainMatch': [modelGuard],
  'Mutation.createGameResult': [modelGuard, resultGuard],
  // (round 10) progress on an account: one row per user, at most 100 KB
  'Mutation.createUserProfile': [modelGuard],
  'Mutation.updateUserProfile': [modelGuard],
  'Query.listClassrooms': [modelGuard],
  'Query.listBattles': [modelGuard],
  'Query.listChainMatches': [modelGuard],
  'Query.listBattlePlayers': [modelGuard],
  'Query.listGameResults': [modelGuard],
  'Query.listAssignments': [modelGuard],
  'Query.classroomsByCode': [modelGuard],
  'Query.battlesByCode': [modelGuard],
  'Query.chainMatchesByCode': [modelGuard],
  'Query.assignmentsByClass': [modelGuard],
  'Subscription.onCreateBattle': [modelGuard],
  'Subscription.onUpdateBattle': [modelGuard],
  'Subscription.onDeleteBattle': [modelGuard],
  'Subscription.onCreateBattlePlayer': [modelGuard],
  'Subscription.onUpdateBattlePlayer': [modelGuard],
  'Subscription.onDeleteBattlePlayer': [modelGuard],
  'Subscription.onCreateChainMatch': [modelGuard],
  'Subscription.onUpdateChainMatch': [modelGuard],
  'Subscription.onDeleteChainMatch': [modelGuard],
};
const guarded = new Set<string>();
for (const child of backend.data.node.findAll()) {
  if (!(child instanceof CfnResolver)) continue;
  const key = `${child.typeName}.${child.fieldName}`;
  const guards = GUARDED[key];
  if (!guards) continue;
  const config = child.pipelineConfig as CfnResolver.PipelineConfigProperty | undefined;
  if (!config?.functions) throw new Error(`audit guard: ${key} is not a pipeline resolver`);
  child.pipelineConfig = { functions: [...guards.map((g) => g.attrFunctionId), ...(config.functions as string[])] };
  guarded.add(key);
}
// a renamed field would silently lose its guard: fail the build instead
const missing = Object.keys(GUARDED).filter((k) => !guarded.has(k));
if (missing.length) throw new Error(`audit guard: no resolver for ${missing.join(', ')}`);
