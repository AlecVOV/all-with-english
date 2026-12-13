/**
 * setFolderClasses, step 3 (steps 1–2: loadFolder.js, loadFolderClasses.js):
 * write the folder's new class list (resource.ts, note ◊◊).
 * - Every class asked for must exist; a teacher may ask only for their own.
 * - A teacher's list says nothing about other teachers' classes: those
 *   already on the folder stay. An admin's list is the whole new list.
 * - Classes that no longer exist are dropped.
 * - Empty result = community folder (the attribute is removed).
 * The write is conditional on the list read in step 1, so two teachers
 * changing the same folder at once cannot wipe out each other's classes.
 */
import { util } from '@aws-appsync/utils';

function caller(ctx) {
  const id = ctx.identity || {};
  const claims = id.claims || {};
  const groups = id.groups || claims['cognito:groups'] || [];
  const admin = groups.indexOf('admins') >= 0;
  const staff = admin || groups.indexOf('teachers') >= 0;
  return { sub: id.sub || claims.sub || null, staff: staff, admin: admin };
}

/** The new list. owners: classId → owner sub, '' (none) or null (no such class). */
function nextClassIds(who, old, requested, owners) {
  requested.forEach((id) => {
    const owner = owners[id];
    if (owner === null || owner === undefined) util.error('Không tìm thấy lớp ' + id + ' (có thể đã bị xoá).', 'NotFound');
    if (!who.admin && owner !== who.sub) util.error('Bạn chỉ gán được thư mục cho lớp của chính mình.', 'Unauthorized');
  });
  const keep = old.filter((id) => {
    if (requested.indexOf(id) >= 0) return true;
    if (who.admin) return false;
    const owner = owners[id];
    // not looked up (over the limit): leave it alone
    if (owner === undefined) return true;
    // the class is gone
    if (owner === null) return false;
    // another teacher's class stays; the caller's own is taken off
    return owner !== who.sub;
  });
  return keep.concat(requested.filter((id) => old.indexOf(id) < 0));
}

export function request(ctx) {
  const who = caller(ctx);
  if (!who.staff) util.error('Chỉ giáo viên hoặc quản trị viên được gán thư mục cho lớp.', 'Unauthorized');
  if (!who.sub) util.error('Không xác định được tài khoản.', 'Unauthorized');
  // (audit 1.4) a teacher gives only their own folders to classes; folders without an owner: admins only
  if (!who.admin && ctx.stash.folder.owner !== who.sub) util.error('Bạn chỉ gán lớp cho thư mục của chính mình.', 'Unauthorized');
  const next = nextClassIds(who, ctx.stash.old, ctx.stash.requested, ctx.stash.owners);
  const now = util.time.nowISO8601();

  const values = { ':u': now };
  let expression = 'SET #u = :u REMOVE #c';
  if (next.length) {
    values[':c'] = next;
    expression = 'SET #c = :c, #u = :u';
  }
  // the list is still what step 1 read
  const raw = ctx.stash.folder.classIds;
  const hadList = Array.isArray(raw) && raw.length > 0;
  const unchanged = hadList ? '#c = :old' : '(attribute_not_exists(#c) OR attribute_type(#c, :nul) OR #c = :none)';
  const condValues = hadList ? { ':old': raw } : { ':nul': 'NULL', ':none': [] };
  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ id: ctx.stash.folder.id }),
    update: {
      expression: expression,
      expressionNames: { '#c': 'classIds', '#u': 'updatedAt' },
      expressionValues: util.dynamodb.toMapValues(values),
    },
    condition: {
      expression: 'attribute_exists(#id) AND ' + unchanged,
      expressionNames: { '#id': 'id', '#c': 'classIds' },
      expressionValues: util.dynamodb.toMapValues(condValues),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    if (ctx.error.type === 'DynamoDB:ConditionalCheckFailedException')
      util.error('Thư mục vừa được người khác thay đổi. Tải lại trang rồi thử lại.', 'Conflict');
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
