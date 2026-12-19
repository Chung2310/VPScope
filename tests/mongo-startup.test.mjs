import assert from 'node:assert/strict';
import test from 'node:test';
import { MongoClient, MongoNetworkError } from 'mongodb';
import { connectStore } from '../dist/server/database.js';

test('startup limits index concurrency and retries only temporary failures', async (t) => {
  Object.assign(process.env, {
    VPSCOPE_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    MONGODB_URI: 'mongodb://mongodb/vpscope',
    MONGODB_USER: '', MONGODB_PASSWORD: '', VPSCOPE_SEED_DEMO: 'false',
  });
  let calls = 0;
  let active = 0;
  let indexes = 0;
  const connect = t.mock.method(MongoClient.prototype, 'connect', async () => {
    if (++calls === 1) throw new MongoNetworkError('temporary');
  });
  const empty = () => ({ toArray: async () => [] });
  const collection = {
    find: empty, listIndexes: empty, findOne: async () => null,
    updateOne: async () => {}, updateMany: async () => {},
    async createIndex() {
      assert.equal(++active, 1);
      await Promise.resolve();
      active--;
      if (++indexes === 2) throw new MongoNetworkError('temporary');
    },
  };
  t.mock.method(MongoClient.prototype, 'db', () => ({ collection: () => collection }));
  await connectStore();
  assert.equal(calls, 2);
  assert.ok(indexes > 2);
  connect.mock.mockImplementation(async () => { throw Object.assign(Error(), { code: 18 }); });
  await assert.rejects(connectStore(), /authentication failed/);
  assert.equal(connect.mock.callCount(), 3);
});
