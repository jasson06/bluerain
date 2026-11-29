const { createHash, randomUUID } = require('crypto');
const path = require('path');

const POLL_INTERVAL = 5 * 60 * 1000;
const RECONNECT_DELAY = 5000;
const MAX_BACKOFF = 60 * 60 * 1000;
const BATCH_SIZE = 20;
const UID_WINDOW = 5000;
const MAX_ATTEMPTS = 5;
const MAX_MESSAGE_BYTES = 20 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const IMAP_HOST = 'imap.gmail.com';

const hash = value => createHash('sha256').update(value).digest('hex');
const retryDelay = attempts => Math.min(POLL_INTERVAL * 2 ** (attempts - 1), MAX_BACKOFF);

function openImapSession(imap) {
  const controller = new AbortController();
  const { signal } = controller;
  imap.on('error', error => controller.abort(error));
  imap.once('close', () => controller.abort(new Error('IMAP connection closed')));
  imap.once('uidvalidity', () => controller.abort(new Error('IMAP mailbox UIDVALIDITY changed during the scan')));

  function run(operation) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const onAbort = () => done(signal.reason);
      function done(error, result) {
        signal.removeEventListener('abort', onAbort);
        if (error) reject(error);
        else resolve(result);
      }
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        operation(done);
      } catch (error) {
        done(error);
      }
    });
  }

  function fetch(uid, withBody) {
    return run(done => {
      let attributes;
      let received = false;
      let size = 0;
      const chunks = [];
      const request = imap.fetch(uid, withBody
        ? { bodies: '', markSeen: false }
        : { size: true, markSeen: false });
      request.on('message', message => {
        message.once('attributes', value => { attributes = value; });
        message.on('body', stream => {
          received = true;
          stream.on('data', chunk => {
            size += chunk.length;
            if (size <= MAX_MESSAGE_BYTES) chunks.push(chunk);
          });
          stream.once('error', error => controller.abort(error));
        });
      });
      request.once('error', done);
      request.once('end', () => done(null, attributes?.uid === uid
        ? {
            ...attributes,
            oversized: size > MAX_MESSAGE_BYTES,
            raw: received && size <= MAX_MESSAGE_BYTES ? Buffer.concat(chunks, size) : null
          }
        : null));
    });
  }

  return {
    signal,
    connect: () => run(done => {
      imap.once('ready', () => done());
      imap.connect();
    }),
    // Read-only, including messages a person already opened.
    openInbox: () => run(done => imap.openBox('INBOX', true, done)),
    search: (first, last) => run(done => imap.search([['UID', `${first}:${last}`]], done)),
    fetch,
    close: () => {
      if (signal.aborted) {
        imap.destroy();
        return;
      }
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          imap.destroy();
          finish();
        }, 5000);
        function finish() {
          clearTimeout(timer);
          imap.removeListener('close', finish);
          resolve();
        }
        imap.once('close', finish);
        imap.end();
      });
    }
  };
}

function receiptExtension({ content, contentDisposition, related }) {
  if (contentDisposition === 'inline' || related || !Buffer.isBuffer(content)
    || content.length > MAX_ATTACHMENT_BYTES) return null;

  if (content.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  if (content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (content.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (content.toString('latin1', 0, 4) === 'RIFF' && content.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

async function saveAttachment(context, job, attachment, index, extension, receivedAt) {
  // The expense _id doubles as the unique attachment import key (including MIME part order).
  const key = hash(`expense-receipt:${job._id}:${index}`);
  const receiptHash = hash(attachment.content);
  const filename = `${hash(`${key}:${receiptHash}`)}.${extension}`;
  const filepath = path.join(context.ATTACHMENTS_DIR, filename);
  const storage = context.fs.promises;
  const tempFile = path.join(context.ATTACHMENTS_DIR, `.${key}-${randomUUID()}.tmp`);
  try {
    await storage.writeFile(tempFile, attachment.content, { flag: 'wx' });
    await storage.rename(tempFile, filepath);
  } catch (error) {
    await storage.rm(tempFile, { force: true });
    throw error;
  }

  const now = new Date();
  await context.Expense.updateOne({ _id: key.slice(0, 24) }, {
    $setOnInsert: {
      date: receivedAt instanceof Date && Number.isFinite(receivedAt.valueOf())
        ? receivedAt.toISOString().slice(0, 10)
        : now.toISOString().slice(0, 10),
      receiptPath: `/uploads/email-receipts/${filename}`,
      receiptName: path.win32.basename(attachment.filename || filename).slice(0, 255),
      receiptType: extension === 'pdf' ? 'pdf' : 'image',
      receiptHash,
      status: 'missing info',
      source: 'imap',
      createdAt: now,
      updatedAt: now
    }
  }, { upsert: true, timestamps: false });
}

async function discoverMessages(state, session, mailbox, box) {
  const latest = box.uidnext - 1;
  const checkpointId = `inbox:${mailbox}`;
  const checkpoint = await state.findOneAndUpdate({ _id: checkpointId }, {
    $setOnInsert: { uidValidity: box.uidvalidity, lastUid: latest }
  }, { upsert: true, returnDocument: 'after' });

  if (checkpoint.uidValidity !== box.uidvalidity) {
    throw new Error('Inbox UIDVALIDITY changed; receipt sync paused until the mailbox is reconciled');
  }
  if (checkpoint.lastUid >= latest) return false;

  const first = checkpoint.lastUid + 1;
  const last = Math.min(latest, first + UID_WINDOW - 1);
  const results = await session.search(first, last);
  const uids = results.filter(uid => Number.isInteger(uid) && uid >= first && uid <= last)
    .sort((a, b) => a - b).slice(0, BATCH_SIZE);
  const nextAttemptAt = new Date();
  if (uids.length) {
    await state.bulkWrite(uids.map(uid => ({
      updateOne: {
        filter: { _id: `message:${mailbox}:${box.uidvalidity}:${uid}` },
        update: { $setOnInsert: {
          mailbox, uidValidity: box.uidvalidity, uid, status: 'pending', attempts: 0, nextAttemptAt
        } },
        upsert: true
      }
    })));
  }
  // An interrupted discovery replays these upserts before moving the checkpoint.
  await state.updateOne({ _id: checkpointId, uidValidity: box.uidvalidity }, {
    $max: { lastUid: uids.length === BATCH_SIZE ? uids[uids.length - 1] : last }
  });
  return last < latest || uids.length === BATCH_SIZE;
}

async function importMessage(context, session, job) {
  const metadata = await session.fetch(job.uid, false);
  if (!metadata) return { status: 'needs_attention', reason: 'message_no_longer_in_inbox' };
  if (metadata.size > MAX_MESSAGE_BYTES) return { status: 'needs_attention', reason: 'message_too_large' };
  const message = await session.fetch(job.uid, true);
  if (!message) return { status: 'needs_attention', reason: 'message_no_longer_in_inbox' };
  if (message.oversized) return { status: 'needs_attention', reason: 'message_too_large' };
  if (!message.raw?.length) throw new Error('IMAP did not return the message body');

  const parsed = await context.simpleParser(message.raw, { skipImageLinks: true });
  let saved = 0;
  let skipped = 0;
  for (const [index, attachment] of parsed.attachments.entries()) {
    const extension = receiptExtension(attachment);
    if (!extension) {
      skipped += 1;
      continue;
    }
    await saveAttachment(context, job, attachment, index, extension, metadata.date);
    saved += 1;
  }
  return { status: saved ? 'imported' : 'skipped', saved, skipped };
}

module.exports = function createReceiptInbox(context) {
  let running;
  let indexed;
  let polling = false;
  let connection;
  let timer;
  let pollingScan = false;
  let requested = false;
  let failures = 0;

  function requestScan() {
    if (!polling) return;
    requested = true;
    if (!pollingScan) {
      clearTimeout(timer);
      void poll();
    }
  }

  async function releaseConnection(current) {
    if (!current) return;
    if (connection === current) connection = undefined;
    current.imap.removeListener('mail', requestScan);
    current.session.signal.removeEventListener('abort', requestScan);
    await current.session.close();
  }

  async function scan() {
    const receiptUser = process.env.EXPENSE_EMAIL_USER?.trim();
    const receiptPassword = process.env.EXPENSE_EMAIL_PASS?.trim();
    if (Boolean(receiptUser) !== Boolean(receiptPassword)) {
      console.error('Receipt inbox configuration is incomplete: set both EXPENSE_EMAIL_USER and EXPENSE_EMAIL_PASS.');
      return false;
    }
    const user = receiptUser || process.env.EMAIL_USER?.trim();
    const configuredPassword = receiptPassword || process.env.EMAIL_PASS;
    if (!user || !configuredPassword) {
      console.error('Receipt inbox configuration is incomplete: set the inbox credentials before enabling ingestion.');
      return false;
    }
    const password = /^[a-z]{4}( [a-z]{4}){3}$/i.test(configuredPassword.trim())
      ? configuredPassword.trim().replace(/ /g, '')
      : configuredPassword;

    const state = context.mongoose.connection.db.collection('expense_receipt_sync');
    if (!indexed) {
      await state.createIndex({ mailbox: 1, uidValidity: 1, status: 1, nextAttemptAt: 1, uid: 1 });
      indexed = true;
    }
    if (connection && (connection.session.signal.aborted
      || connection.user !== user || connection.password !== password)) {
      await releaseConnection(connection);
    }
    if (!connection) {
      const imap = new context.Imap({
        user, password, host: IMAP_HOST, port: 993, tls: true,
        tlsOptions: { servername: IMAP_HOST, rejectUnauthorized: true },
        connTimeout: 15000, authTimeout: 15000, socketTimeout: 120000,
        keepalive: { interval: 10000, idleInterval: 60000, forceNoop: false }
      });
      connection = { imap, session: openImapSession(imap), user, password, connected: false };
      imap.on('mail', requestScan);
      connection.session.signal.addEventListener('abort', requestScan, { once: true });
    }
    const current = connection;
    const { session } = current;

    try {
      if (!current.connected) {
        await session.connect();
        current.connected = true;
      }
      const box = await session.openInbox();
      if (box.persistentUIDs === false || !Number.isInteger(box.uidvalidity)
        || !Number.isInteger(box.uidnext) || box.uidnext < 1) {
        throw new Error('IMAP did not return a valid mailbox checkpoint');
      }
      const mailbox = hash(user.toLowerCase());
      const moreMessages = await discoverMessages(state, session, mailbox, box);
      const jobs = await state.find({
        mailbox, uidValidity: box.uidvalidity, status: 'pending', nextAttemptAt: { $lte: new Date() }
      }).sort({ nextAttemptAt: 1, uid: 1 }).limit(BATCH_SIZE).toArray();

      for (const job of jobs) {
        session.signal.throwIfAborted();
        const filter = { _id: job._id, status: 'pending', attempts: job.attempts };
        let result;
        try {
          result = await importMessage(context, session, job);
        } catch (error) {
          session.signal.throwIfAborted();
          const attempts = job.attempts + 1;
          console.error('Receipt inbox could not import message:', {
            uid: job.uid, attempts, code: error.code || error.name
          });
          result = {
            attempts,
            status: attempts < MAX_ATTEMPTS ? 'pending' : 'needs_attention',
            reason: 'import_failed',
            nextAttemptAt: new Date(Date.now() + retryDelay(attempts))
          };
        }
        await state.updateOne(filter, { $set: { ...result, updatedAt: new Date() } });
        if (result.status === 'needs_attention') {
          console.warn('Receipt inbox message needs attention:', { uid: job.uid, reason: result.reason });
        }
      }
      if (polling && (moreMessages || jobs.length === BATCH_SIZE)) requested = true;
      return true;
    } catch (error) {
      await releaseConnection(current);
      throw error;
    } finally {
      if (!polling && connection === current) await releaseConnection(current);
    }
  }

  function checkEmailInbox() {
    if (!running) running = scan().finally(() => { running = undefined; });
    return running;
  }

  async function poll() {
    if (!polling || pollingScan) return;
    pollingScan = true;
    requested = false;
    let success = false;
    try {
      success = await checkEmailInbox();
    } catch (error) {
      if (polling) console.error('Receipt inbox scan failed:', error.message);
    } finally {
      pollingScan = false;
    }
    if (!polling) return;
    failures = success ? 0 : failures + 1;
    const delay = success
      ? (requested ? 0 : POLL_INTERVAL)
      : Math.min(RECONNECT_DELAY * 2 ** (failures - 1), POLL_INTERVAL);
    timer = setTimeout(poll, delay);
    timer.unref();
  }

  function startReceiptInboxPolling() {
    if (polling) return;
    polling = true;
    failures = 0;
    void poll();
  }

  async function stopReceiptInboxPolling() {
    polling = false;
    clearTimeout(timer);
    await releaseConnection(connection);
  }

  return { checkEmailInbox, startReceiptInboxPolling, stopReceiptInboxPolling };
};
