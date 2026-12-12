import { defineBackend } from '@aws-amplify/backend';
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

// Teacher accounts are created by an admin only (DEPLOY.md): nobody can sign
// up from the app or by calling Cognito directly. Updated in place, the user
// pool is not replaced.
cfnUserPool.adminCreateUserConfig = { allowAdminCreateUserOnly: true };

// Point-in-time recovery: continuous backups for the last 35 days, so a bad
// edit or delete by any guest can be undone (restore steps: DEPLOY.md). Billed
// per GB of table size — these tables hold a few KB, so it costs ~nothing.
// The tables are Amplify's custom AmplifyDynamoDBTable resource, not plain
// CfnTables, hence amplifyDynamoDbTables (keyed by model name).
const { amplifyDynamoDbTables } = backend.data.resources.cfnResources;
// Battle / BattlePlayer / ChainMatch are throwaway game rooms: no PITR.
for (const model of ['WordSet', 'Word', 'Folder', 'Classroom', 'GameResult', 'Assignment']) {
  amplifyDynamoDbTables[model].pointInTimeRecoveryEnabled = true;
}
