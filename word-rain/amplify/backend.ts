import { defineBackend } from '@aws-amplify/backend';
import { Stack } from 'aws-cdk-lib';
import { CfnFunctionConfiguration } from 'aws-cdk-lib/aws-appsync';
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
for (const model of ['Battle', 'BattlePlayer', 'ChainMatch']) {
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
