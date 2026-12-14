/**
 * The server-side checks put in front of Amplify's model resolvers for the
 * game tables (amplify/data/guards, wired in amplify/backend.ts).
 * @aws-appsync/utils is replaced by tests/mocks/appsyncUtils.
 */
import { describe, expect, it } from 'vitest';
import * as model from '../amplify/data/guards/modelGuard.js';
import * as player from '../amplify/data/guards/playerGuard.js';
import * as result from '../amplify/data/guards/resultGuard.js';
import { NOW_ISO } from './mocks/appsyncUtils';

const NOW = Math.floor(Date.parse(NOW_ISO) / 1000);
const DAY = 86400;
const guest = { cognitoIdentityPoolId: 'pool', cognitoIdentityId: 'ap-southeast-1:x', cognitoIdentityAuthType: 'unauthenticated' };
const teacher = { sub: 't1', claims: { sub: 't1' }, groups: ['teachers'] };
const run = (field: string, args: Record<string, unknown>, identity: unknown = guest) => () => model.request({ info: { fieldName: field }, args, identity } as never);

const playerRow = { id: 'p1', battleId: 'b1', name: 'Lan', score: 0, hits: 0, answeredIndex: -1, expiresAt: NOW + 6 * 3600 };
const room = { id: 'm1', code: 'ABCDEF', nameA: 'An', status: 'waiting', chain: '[]', turn: 'A', turnNo: 0, heartsA: 3, heartsB: 3, scoreA: 0, scoreB: 0, seconds: 15, expiresAt: NOW + 6 * 3600 };
const resultRow = {
  id: 'r1', wordSetId: 'w1', classId: 'c1', teacher: 't1', studentName: 'Lan', rule: 'practice', style: 'type', speed: 'medium',
  points: 10, cleared: 5, misses: 1, seconds: 60, completed: true, missedWordIds: ['a'], expiresAt: NOW + 90 * DAY,
};

describe('modelGuard: no mass listing, no streams of every room (audit 1.4)', () => {
  it('players may not list classes, rooms, players, results or assignments', () => {
    for (const f of ['listClassrooms', 'listBattles', 'listChainMatches', 'listBattlePlayers', 'listGameResults', 'listAssignments']) expect(run(f, {})).toThrow();
    // a teacher lists their own classes/battles/results (owner rules); every player row and room: admins only
    for (const f of ['listClassrooms', 'listBattles', 'listGameResults', 'listAssignments']) expect(run(f, {}, teacher)).not.toThrow();
    const admin = { sub: 'a1', claims: { sub: 'a1' }, groups: ['admins'] };
    for (const f of ['listBattlePlayers', 'listChainMatches']) {
      expect(run(f, {}, teacher)).toThrow();
      expect(run(f, {}, admin)).not.toThrow();
    }
  });

  it('they look one up by code (index) with a small page', () => {
    expect(run('classroomsByCode', { code: 'ABCDEF', limit: 100 })).not.toThrow();
    expect(run('battlesByCode', { code: 'ABCDEF', limit: 5000 })).toThrow(/Số dòng/);
  });

  it('subscriptions: one room only, never every new room', () => {
    expect(run('onCreateBattle', {})).toThrow();
    expect(run('onUpdateBattle', {})).toThrow();
    expect(run('onUpdateBattle', { filter: { id: { eq: 'b1' } } })).not.toThrow();
    // (audit 2) phones read the players at the reveal; only the host (a teacher) follows them live
    expect(run('onUpdateBattlePlayer', { filter: { battleId: { eq: 'b1' } } })).toThrow(/Unauthorized/);
    expect(run('onCreateBattlePlayer', { filter: { battleId: { eq: 'b1' } } })).toThrow(/Unauthorized/);
    expect(run('onUpdateBattlePlayer', { filter: { battleId: { eq: 'b1' } } }, teacher)).not.toThrow();
    expect(run('onCreateBattlePlayer', { filter: {} })).toThrow();
    expect(run('onUpdateChainMatch', { filter: { code: { eq: 'ABCDEF' } } })).toThrow();
  });
});

describe('modelGuard: what a player may write (audit 1.2, 1.5)', () => {
  it('a new player row: clean starting values, a short name, expiring within a day', () => {
    expect(run('createBattlePlayer', { input: playerRow })).not.toThrow();
    expect(run('createBattlePlayer', { input: { ...playerRow, score: 9999 } })).toThrow(/Điểm ban đầu/);
    expect(run('createBattlePlayer', { input: { ...playerRow, name: 'x'.repeat(41) } })).toThrow(/Tên/);
    expect(run('createBattlePlayer', { input: { ...playerRow, expiresAt: NOW + 2 * DAY } })).toThrow(/expiresAt/);
    const { expiresAt: _, ...noExpiry } = playerRow;
    expect(run('createBattlePlayer', { input: noExpiry })).toThrow(/expiresAt/);
  });

  it('a player update touches only the answer fields, in range', () => {
    const answer = { id: 'p1', score: 180, hits: 1, answeredIndex: 0, lastCorrect: true, lastPoints: 180 };
    expect(run('updateBattlePlayer', { input: answer })).not.toThrow();
    expect(run('updateBattlePlayer', { input: { ...answer, name: 'Hacker' } })).toThrow(/name/);
    expect(run('updateBattlePlayer', { input: { ...answer, lastPoints: 5000 } })).toThrow();
  });

  it('a new word-chain room starts empty and clean', () => {
    expect(run('createChainMatch', { input: room })).not.toThrow();
    expect(run('createChainMatch', { input: { ...room, chain: JSON.stringify([{ word: 'x', by: 'A', points: 1 }]) } })).toThrow(/ban đầu/);
    expect(run('createChainMatch', { input: { ...room, code: 'abc' } })).toThrow(/Mã phòng/);
    expect(run('createChainMatch', { input: { ...room, heartsA: 99 } })).toThrow(/ban đầu/);
  });

  it('a turn: a chain of bounded size and shape, sane numbers, no other fields', () => {
    const chain = Array.from({ length: 20 }, (_, i) => ({ word: `word${i}`, by: i % 2 ? 'B' : 'A', points: 5, lesson: false }));
    const turn = { id: 'm1', chain: JSON.stringify(chain), turn: 'B', turnNo: 21, heartsA: 3, heartsB: 2, scoreA: 50, scoreB: 45, deadline: new Date((NOW + 15) * 1000).toISOString() };
    expect(run('updateChainMatch', { input: turn })).not.toThrow();
    expect(run('updateChainMatch', { input: { ...turn, chain } })).not.toThrow();
    // 300 entries of the longest word fit; junk smuggled into an entry does not
    const full = Array.from({ length: 300 }, () => ({ word: 'w'.repeat(80), by: 'A', points: 1 }));
    expect(run('updateChainMatch', { input: { ...turn, chain: JSON.stringify(full) } })).not.toThrow();
    expect(run('updateChainMatch', { input: { ...turn, chain: JSON.stringify([...full.slice(1), { word: 'x', by: 'A', points: 1 }]) } })).not.toThrow();
    const junk = [{ word: 'x', by: 'A', points: 1, note: 'j'.repeat(50000) }];
    expect(run('updateChainMatch', { input: { ...turn, chain: JSON.stringify(junk) } })).toThrow(/quá dài/);
    expect(run('updateChainMatch', { input: { ...turn, chain: JSON.stringify([...full, full[0]]) } })).toThrow(/Chuỗi từ/);
    expect(run('updateChainMatch', { input: { ...turn, chain: JSON.stringify([{ word: 'x', by: 'C', points: 1 }]) } })).toThrow(/Người nối/);
    expect(run('updateChainMatch', { input: { ...turn, heartsB: 7 } })).toThrow(/Tim/);
    expect(run('updateChainMatch', { input: { ...turn, code: 'ZZZZZZ' } })).toThrow(/code/);
    expect(run('updateChainMatch', { input: { ...turn, deadline: '2030-01-01T00:00:00Z' } })).toThrow(/Hạn lượt/);
    expect(run('updateChainMatch', { input: { id: 'm1', nameB: 'Bình', status: 'playing', deadline: turn.deadline } })).not.toThrow();
  });

  it('a result: bounded fields, about 90 days of life', () => {
    expect(run('createGameResult', { input: resultRow })).not.toThrow();
    expect(run('createGameResult', { input: { ...resultRow, expiresAt: NOW + 365 * DAY } })).toThrow(/expiresAt/);
    expect(run('createGameResult', { input: { ...resultRow, missedWordIds: Array.from({ length: 201 }, (_, i) => `w${i}`) } })).toThrow(/trượt/);
    expect(run('createGameResult', { input: { ...resultRow, studentName: 'x'.repeat(41) } })).toThrow(/Tên/);
    expect(run('createGameResult', { input: { ...resultRow, extra: 'x'.repeat(100000) } })).toThrow(/extra/);
  });

  it('every new battle expires within a day, even one a teacher makes; teachers are otherwise not limited here', () => {
    expect(run('createBattle', { input: { expiresAt: NOW + 6 * 3600 } }, teacher)).not.toThrow();
    expect(run('createBattle', { input: { expiresAt: NOW + 30 * DAY } }, teacher)).toThrow(/expiresAt/);
    expect(run('updateBattlePlayer', { input: { id: 'p1', name: 'x' } }, teacher)).not.toThrow();
  });
});

describe('playerGuard: one answer forward at a time (audit 1.5)', () => {
  const check = (input: Record<string, unknown>, old: Record<string, unknown> | null = { ...playerRow, score: 100, hits: 1, answeredIndex: 0 }) => () =>
    player.response({ args: { input }, identity: guest, result: old } as never);

  it('reads the row by id', () => {
    expect(player.request({ args: { input: { id: 'p1' } } } as never)).toMatchObject({ operation: 'GetItem', key: { id: 'p1' } });
  });

  it('lets one answer through: next question, up to 200 points, at most one hit', () => {
    expect(check({ id: 'p1', answeredIndex: 1, score: 300, hits: 2 })).not.toThrow();
    expect(check({ id: 'p1', answeredIndex: 1, score: 100, hits: 1 })).not.toThrow();
    expect(check({ id: 'p1', answeredIndex: 0, score: 100, hits: 1 })).not.toThrow(); // the same write again (a retry)
  });

  it('refuses answering twice, too many points, extra hits, or points without a hit', () => {
    expect(check({ id: 'p1', answeredIndex: 0, score: 300, hits: 2 })).toThrow();
    expect(check({ id: 'p1', answeredIndex: 1, score: 5000, hits: 2 })).toThrow();
    expect(check({ id: 'p1', answeredIndex: 1, score: 200, hits: 3 })).toThrow();
    expect(check({ id: 'p1', answeredIndex: 1, score: 200, hits: 1 })).toThrow();
    expect(check({ id: 'p1', answeredIndex: 1, score: 0, hits: 1 })).toThrow();
    expect(check({ id: 'ghost', answeredIndex: 1, score: 0, hits: 0 }, null)).toThrow(/Không tìm thấy/);
  });
});

describe('resultGuard: the teacher of a result is the class owner (audit 1.3, 1.5)', () => {
  const check = (input: Record<string, unknown>, cls: Record<string, unknown> | null) => () =>
    result.response({ args: { input }, identity: guest, result: cls } as never);

  it('reads the class by id ("-" without one)', () => {
    expect(result.request({ args: { input: { classId: 'c1' } } } as never)).toMatchObject({ key: { id: 'c1' } });
    expect(result.request({ args: { input: {} } } as never)).toMatchObject({ key: { id: '-' } });
  });

  it('only the class owner, or nobody without a class', () => {
    expect(check(resultRow, { id: 'c1', owner: 't1' })).not.toThrow();
    expect(check({ ...resultRow, teacher: 'someone-else' }, { id: 'c1', owner: 't1' })).toThrow(/không khớp/);
    expect(check({ ...resultRow, classId: null, teacher: null }, null)).not.toThrow();
    expect(check({ ...resultRow, classId: null, teacher: 't1' }, null)).toThrow(/không khớp/);
  });
});
