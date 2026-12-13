/**
 * setFolderClasses, step 2: look up every class involved (the ones asked for
 * and the ones already on the folder) to learn who owns each. One
 * TransactGetItems; the folder itself is read again so the list is never
 * empty (DynamoDB refuses an empty one).
 */
import { util } from '@aws-appsync/utils';

/** at most this many classes on one folder */
const MAX_CLASSES = 50;

function table(ctx, model) {
  return model + '-' + ctx.stash.awsAppsyncApiId + '-NONE';
}

/** unique, non-empty strings, in order */
function cleanIds(v) {
  const out = [];
  if (!Array.isArray(v)) return out;
  v.forEach((id) => {
    if (typeof id === 'string' && id && out.indexOf(id) < 0) out.push(id);
  });
  return out;
}

export function request(ctx) {
  const folder = ctx.stash.folder;
  const requested = cleanIds(ctx.args.classIds);
  if (requested.length > MAX_CLASSES) util.error('Một thư mục gán được tối đa ' + MAX_CLASSES + ' lớp.', 'BadRequest');
  const old = cleanIds(folder.classIds);
  // TransactGetItems takes 100 items: the folder + 99 classes
  const lookUp = requested.concat(old.filter((id) => requested.indexOf(id) < 0)).slice(0, 99);
  ctx.stash.requested = requested;
  ctx.stash.old = old;
  ctx.stash.lookUp = lookUp;
  const items = [{ table: table(ctx, 'Folder'), key: util.dynamodb.toMapValues({ id: folder.id }) }];
  lookUp.forEach((id) => {
    items.push({ table: table(ctx, 'Classroom'), key: util.dynamodb.toMapValues({ id: id }) });
  });
  return { operation: 'TransactGetItems', transactItems: items };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  const items = (ctx.result && ctx.result.items) || [];
  // classId → its owner's sub ('' when the class has none), or null when the class does not exist
  const owners = {};
  ctx.stash.lookUp.forEach((id, i) => {
    const c = items[i + 1];
    owners[id] = c ? c.owner || '' : null;
  });
  ctx.stash.owners = owners;
  return ctx.result;
}
