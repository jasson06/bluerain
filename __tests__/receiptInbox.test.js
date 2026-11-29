const { EventEmitter } = require('events');
const path = require('path');
const { simpleParser } = require('mailparser');
const createEmailFlow = require('../server/flows/email');

const pdf = Buffer.from('%PDF-1.4 fixture');
const mail = (...attachments) => Buffer.from([
  'Subject: Receipt',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="receipt"',
  '',
  ...attachments.flatMap(([filename, content, disposition = 'attachment']) => [
    '--receipt',
    `Content-Disposition: ${disposition}; filename="${filename}"`,
    'Content-Type: application/octet-stream',
    'Content-Transfer-Encoding: base64',
    '',
    content.toString('base64')
  ]),
  '--receipt--',
  ''
].join('\r\n'));

function fixture() {
  const box = { uidvalidity: 100, uidnext: 10 };
  const messages = new Map();
  const records = new Map();
  const expenses = new Map();
  const sessions = [];
  const matches = (record, filter) => record && Object.entries(filter).every(([key, value]) =>
    value?.$lte ? record[key] <= value.$lte : record[key] === value);
  const state = {
    createIndex: jest.fn(),
    findOneAndUpdate: jest.fn(async ({ _id }, { $setOnInsert }) => {
      if (!records.has(_id)) records.set(_id, { _id, ...$setOnInsert });
      return { ...records.get(_id) };
    }),
    bulkWrite: jest.fn(async ops => {
      for (const { updateOne: { filter: { _id }, update: { $setOnInsert } } } of ops) {
        if (!records.has(_id)) records.set(_id, { _id, ...$setOnInsert });
      }
    }),
    updateOne: jest.fn(async (filter, update) => {
      const record = records.get(filter._id);
      if (matches(record, filter)) {
        if (update.$max) record.lastUid = Math.max(record.lastUid, update.$max.lastUid);
        else Object.assign(record, update.$set);
      }
    }),
    find: filter => ({
      sort: () => ({
        limit: size => ({
          toArray: async () => [...records.values()].filter(record => matches(record, filter))
            .sort((a, b) => a.nextAttemptAt - b.nextAttemptAt || a.uid - b.uid).slice(0, size)
            .map(record => ({ ...record }))
        })
      })
    })
  };
  const imap = jest.fn(() => {
    const connection = new EventEmitter();
    sessions.push(connection);
    connection.connect = jest.fn(() => connection.emit('ready'));
    connection.openBox = jest.fn((name, readOnly, done) => done(null, { ...box }));
    connection.search = jest.fn(([criterion], done) => {
      const [first, last] = criterion[1].split(':').map(Number);
      done(null, [...messages.keys()].filter(uid => uid >= first && uid <= last));
    });
    connection.fetch = jest.fn((uid, options) => {
      const request = new EventEmitter();
      Promise.resolve().then(() => {
        const fixture = messages.get(uid);
        if (fixture) {
          const message = new EventEmitter();
          request.emit('message', message);
          if (options.bodies === '') {
            const body = new EventEmitter();
            message.emit('body', body);
            body.emit('data', fixture.raw);
          }
          message.emit('attributes', {
            uid, date: new Date('2026-11-24T12:00:00Z'), size: fixture.size ?? fixture.raw.length
          });
        }
        request.emit('end');
      });
      return request;
    });
    connection.end = jest.fn(() => connection.emit('close'));
    connection.destroy = jest.fn(() => connection.emit('close'));
    return connection;
  });
  const insertExpense = jest.fn(async ({ _id }, { $setOnInsert }) => {
    if (!expenses.has(_id)) expenses.set(_id, $setOnInsert);
  });
  const context = {
    Imap: imap,
    mongoose: { connection: { db: { collection: () => state } } },
    simpleParser: jest.fn(simpleParser),
    ATTACHMENTS_DIR: path.join('uploads', 'email-receipts'),
    fs: { promises: { writeFile: jest.fn(), rename: jest.fn(), rm: jest.fn() } },
    Expense: { updateOne: insertExpense }
  };
  return {
    box, records, expenses, sessions, state, context, insertExpense,
    newWorker: () => createEmailFlow(context),
    add(uid, raw, extra = {}) {
      messages.set(uid, { raw, ...extra });
      box.uidnext = Math.max(box.uidnext, uid + 1);
    }
  };
}

const originalEnv = process.env;
beforeEach(() => {
  process.env = { ...originalEnv, EMAIL_USER: 'default@example.com', EMAIL_PASS: 'default-test-password' };
  delete process.env.EXPENSE_EMAIL_USER;
  delete process.env.EXPENSE_EMAIL_PASS;
});

afterEach(() => {
  process.env = originalEnv;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('starts from activation, imports read and unread mail in UID order, and leaves Gmail unchanged', async () => {
  process.env.EXPENSE_EMAIL_USER = 'receipts@example.com';
  process.env.EXPENSE_EMAIL_PASS = 'receipt-test-password';
  const inbox = fixture();
  const worker = inbox.newWorker();
  inbox.add(4, mail(['old.pdf', pdf]));
  await worker.checkEmailInbox();
  expect(inbox.expenses.size).toBe(0);
  expect(inbox.context.Imap).toHaveBeenCalledWith(expect.objectContaining({
    user: 'receipts@example.com', password: 'receipt-test-password', host: 'imap.gmail.com', tls: true,
    tlsOptions: { servername: 'imap.gmail.com', rejectUnauthorized: true }
  }));
  expect(process.env.EMAIL_USER).toBe('default@example.com');

  inbox.add(12, mail(['third.pdf', pdf]));
  inbox.add(10, mail(['first.pdf', pdf]), { seen: true });
  inbox.add(11, mail(['second.pdf', pdf]));
  await worker.checkEmailInbox();
  const connection = inbox.sessions[1];
  expect(connection.openBox).toHaveBeenCalledWith('INBOX', true, expect.any(Function));
  expect(connection.search).toHaveBeenCalledWith([['UID', '10:12']], expect.any(Function));
  expect(connection.fetch.mock.calls.filter(([, options]) => options.bodies === '')).toEqual(
    [10, 11, 12].map(uid => [uid, { bodies: '', markSeen: false }])
  );
  expect(connection.end).toHaveBeenCalledTimes(1);
  expect([...inbox.expenses.values()].map(expense => expense.receiptName)).toEqual([
    'first.pdf', 'second.pdf', 'third.pdf'
  ]);
  expect([...inbox.expenses.values()][0]).toMatchObject({
    receiptPath: expect.stringMatching(/^\/uploads\/email-receipts\/[a-f0-9]{64}\.pdf$/),
    date: '2026-11-24', source: 'imap', status: 'missing info'
  });
  expect([...inbox.expenses.values()][0]).not.toHaveProperty('projectId');
});

test('recovers after a partial import on restart without duplicating drafts or blocking newer receipts', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const inbox = fixture();
  const worker = inbox.newWorker();
  await worker.checkEmailInbox();
  expect(inbox.context.Imap).toHaveBeenCalledWith(expect.objectContaining({
    user: 'default@example.com', password: 'default-test-password'
  }));
  inbox.add(10, mail(['first.pdf', pdf], ['second.pdf', pdf]));
  inbox.add(11, mail(['third.pdf', pdf]));
  inbox.insertExpense.mockImplementationOnce(async ({ _id }, { $setOnInsert }) => {
    inbox.expenses.set(_id, { ...$setOnInsert, description: 'Edited while pending' });
  }).mockRejectedValueOnce(new Error('database write interrupted'));

  await worker.checkEmailInbox();
  expect([...inbox.expenses.values()].map(expense => expense.receiptName)).toEqual(['first.pdf', 'third.pdf']);
  jest.setSystemTime(Date.now() + 5 * 60 * 1000);
  const restarted = inbox.newWorker();
  await restarted.checkEmailInbox();
  expect([...inbox.expenses.values()].map(expense => expense.receiptName)).toEqual([
    'first.pdf', 'third.pdf', 'second.pdf'
  ]);
  expect([...inbox.expenses.values()][0].description).toBe('Edited while pending');
  await restarted.checkEmailInbox();
  expect(inbox.insertExpense).toHaveBeenCalledTimes(5);
  expect([...inbox.records.values()].find(record => record.uid === 10).status).toBe('imported');
});

test('does not advance the checkpoint when recording discovered mail fails', async () => {
  const inbox = fixture();
  await inbox.newWorker().checkEmailInbox();
  inbox.add(10, mail(['retry.pdf', pdf]));
  inbox.state.bulkWrite.mockRejectedValueOnce(new Error('could not queue receipt'));
  await expect(inbox.newWorker().checkEmailInbox()).rejects.toThrow('could not queue receipt');
  expect(inbox.sessions[1].end).toHaveBeenCalledTimes(1);
  expect([...inbox.records.values()][0].lastUid).toBe(9);
  await inbox.newWorker().checkEmailInbox();
  expect(inbox.expenses.size).toBe(1);
});

test('skips disguised or inline attachments, and records oversized messages without downloading them', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const inbox = fixture();
  const worker = inbox.newWorker();
  await worker.checkEmailInbox();
  inbox.add(10, mail(['fake.pdf', Buffer.from('<html>not a PDF</html>')], ['inline.pdf', pdf, 'inline']));
  inbox.add(11, mail(['large.pdf', pdf]), { size: 20 * 1024 * 1024 + 1 });
  await worker.checkEmailInbox();
  expect(inbox.expenses.size).toBe(0);
  expect(inbox.sessions[1].fetch.mock.calls.filter(([uid]) => uid === 11)).toEqual([
    [11, { size: true, markSeen: false }]
  ]);
  expect([...inbox.records.values()].filter(record => record.uid).map(record => record.status)).toEqual([
    'skipped', 'needs_attention'
  ]);
});

test('coalesces overlapping scans and pauses instead of using stale UIDs on a mailbox reset', async () => {
  const inbox = fixture();
  const worker = inbox.newWorker();
  const firstScan = worker.checkEmailInbox();
  expect(worker.checkEmailInbox()).toBe(firstScan);
  await firstScan;
  expect(inbox.sessions).toHaveLength(1);
  inbox.box.uidvalidity += 1;
  await expect(worker.checkEmailInbox()).rejects.toThrow('UIDVALIDITY changed');
  expect(inbox.sessions[1].search).not.toHaveBeenCalled();
  expect(inbox.sessions[1].end).toHaveBeenCalledTimes(1);
});

test('keeps IMAP open and imports mail notifications immediately, with safety scans on the same connection', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  const inbox = fixture();
  const worker = inbox.newWorker();
  worker.startReceiptInboxPolling();
  worker.startReceiptInboxPolling();
  await worker.checkEmailInbox();
  await jest.advanceTimersByTimeAsync(0);
  expect(inbox.sessions).toHaveLength(1);
  const connection = inbox.sessions[0];
  expect(connection.end).not.toHaveBeenCalled();
  expect(inbox.context.Imap).toHaveBeenCalledWith(expect.objectContaining({
    socketTimeout: 120000,
    keepalive: { interval: 10000, idleInterval: 60000, forceNoop: false }
  }));
  inbox.add(10, mail(['live.pdf', pdf]));
  const initialScans = connection.openBox.mock.calls.length;
  connection.emit('mail', 1);
  expect(connection.openBox).toHaveBeenCalledTimes(initialScans + 1);
  await worker.checkEmailInbox();
  await jest.advanceTimersByTimeAsync(0);
  expect([...inbox.expenses.values()].map(expense => expense.receiptName)).toEqual(['live.pdf']);
  expect(inbox.sessions).toHaveLength(1);
  const scans = connection.openBox.mock.calls.length;
  inbox.add(11, mail(['missed-notification.pdf', pdf]));
  await jest.advanceTimersByTimeAsync(5 * 60 * 1000);
  expect(connection.openBox).toHaveBeenCalledTimes(scans + 1);
  await worker.checkEmailInbox();
  expect(inbox.expenses.size).toBe(2);
  expect(inbox.sessions).toHaveLength(1);
  await worker.stopReceiptInboxPolling();
  expect(connection.end).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
  expect(inbox.sessions).toHaveLength(1);
});

test('reconnects with backoff after errors and catches up after an idle connection closes', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const inbox = fixture();
  const makeConnection = inbox.context.Imap.getMockImplementation();
  const failedConnection = () => {
    const connection = makeConnection();
    connection.connect = () => connection.emit('error', new Error('test server unavailable'));
    return connection;
  };
  inbox.context.Imap.mockImplementationOnce(failedConnection).mockImplementationOnce(failedConnection);
  const worker = inbox.newWorker();
  worker.startReceiptInboxPolling();
  await jest.advanceTimersByTimeAsync(0);
  expect(inbox.sessions[0].destroy).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(5000);
  expect(inbox.sessions).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(5000);
  expect(inbox.sessions).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(5000);
  expect(inbox.sessions).toHaveLength(3);
  await worker.checkEmailInbox();
  expect(inbox.sessions[2].end).not.toHaveBeenCalled();
  inbox.add(10, mail(['after-reconnect.pdf', pdf]));
  inbox.sessions[2].emit('close');
  await worker.checkEmailInbox();
  await jest.advanceTimersByTimeAsync(0);
  expect(inbox.sessions).toHaveLength(4);
  expect(inbox.expenses.size).toBe(1);
  expect(inbox.sessions[2].destroy).toHaveBeenCalledTimes(1);
  await worker.stopReceiptInboxPolling();
});

test('drains receipt batches and coalesces notifications arriving during an import without reconnecting', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  const inbox = fixture();
  const worker = inbox.newWorker();
  worker.startReceiptInboxPolling();
  await worker.checkEmailInbox();
  await jest.advanceTimersByTimeAsync(0);
  const connection = inbox.sessions[0];
  for (let uid = 10; uid < 35; uid++) inbox.add(uid, mail([`receipt-${uid}.pdf`, pdf]));
  inbox.context.simpleParser.mockImplementationOnce(async raw => {
    inbox.add(35, mail(['arrived-during-import.pdf', pdf]));
    connection.emit('mail', 1);
    connection.emit('mail', 1);
    return simpleParser(raw);
  });
  connection.emit('mail', 25);
  await worker.checkEmailInbox();
  await jest.advanceTimersByTimeAsync(0);
  // Flush immediate follow-up batches, not the five-minute safety interval.
  await jest.advanceTimersByTimeAsync(1);
  expect(connection.openBox.mock.calls.length).toBeGreaterThan(2);
  await worker.checkEmailInbox();
  expect(inbox.expenses.size).toBe(26);
  expect(inbox.insertExpense).toHaveBeenCalledTimes(26);
  expect(inbox.sessions).toHaveLength(1);
  connection.emit('mail', 1);
  await jest.advanceTimersByTimeAsync(0);
  expect(inbox.insertExpense).toHaveBeenCalledTimes(26);
  await worker.stopReceiptInboxPolling();
});

test.each(['EXPENSE_EMAIL', 'EMAIL'])('removes Gmail display grouping from the %s password only for IMAP', async prefix => {
  process.env[`${prefix}_USER`] = 'receipt-test@example.com';
  process.env[`${prefix}_PASS`] = 'abcd efgh ijkl mnop';
  const inbox = fixture();
  await inbox.newWorker().checkEmailInbox();
  expect(inbox.context.Imap).toHaveBeenCalledWith(expect.objectContaining({ password: 'abcdefghijklmnop' }));
  expect(process.env[`${prefix}_PASS`]).toBe('abcd efgh ijkl mnop');
});

test.each(['EXPENSE_EMAIL_USER', 'EXPENSE_EMAIL_PASS'])('does not connect when only %s is set', async key => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  process.env[key] = 'test-value';
  const inbox = fixture();
  await expect(inbox.newWorker().checkEmailInbox()).resolves.toBe(false);
  expect(inbox.context.Imap).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(expect.stringContaining('Receipt inbox configuration is incomplete'));
});
