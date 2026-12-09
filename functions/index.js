'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { randomInt, randomBytes, createHash } = require('node:crypto');

initializeApp();
const db = getFirestore();
const REGION = 'asia-south1';
// App Check is disabled during initial integration because the supplied HTML has no
// registered App Check site key. Enable it after configuring Firebase App Check.
const CALLABLE = { region: REGION, enforceAppCheck: false, maxInstances: 20 };
const MIN_WITHDRAWAL_PAISA = 50000; // LKR 500.00
const MAX_SINGLE_TX_PAISA = 100000000; // LKR 1,000,000.00
const MAX_BALANCE_PAISA = 9000000000000;

function requireUser(request) {
  if (!request.auth || !request.auth.uid) throw new HttpsError('unauthenticated', 'Please sign in.');
  return request.auth.uid;
}
function requireAdmin(request) {
  const uid = requireUser(request);
  if (request.auth.token.admin !== true) throw new HttpsError('permission-denied', 'Administrator permission required.');
  return uid;
}
function validPaisa(value, min = 1) {
  if (!Number.isSafeInteger(value) || value < min || value > MAX_SINGLE_TX_PAISA) {
    throw new HttpsError('invalid-argument', 'Invalid amount. Amount must be integer paisa.');
  }
  return value;
}
function validRequestId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(value)) {
    throw new HttpsError('invalid-argument', 'A unique requestId (16-80 safe characters) is required.');
  }
  return value;
}
function readBalancePaisa(data) {
  if (Number.isSafeInteger(data?.balancePaisa) && data.balancePaisa >= 0) return data.balancePaisa;
  const old = Number(data?.balance || 0);
  if (!Number.isFinite(old) || old < 0) throw new HttpsError('data-loss', 'Invalid legacy wallet balance. Reconcile it before continuing.');
  return Math.round(old * 100);
}
function balanceFields(paisa) {
  if (!Number.isSafeInteger(paisa) || paisa < 0 || paisa > MAX_BALANCE_PAISA) throw new HttpsError('out-of-range', 'Wallet balance limit exceeded.');
  return { balancePaisa: paisa, balance: paisa / 100, balanceUpdatedAt: FieldValue.serverTimestamp() };
}
function ledgerDoc(playerRef, id) { return playerRef.collection('walletLedger').doc(id); }
function hashCode(code) { return createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex'); }
async function requireActiveAgent(uid) {
  const ref = db.collection('agents').doc(uid);
  const snap = await ref.get();
  if (!snap.exists || snap.get('active') !== true) throw new HttpsError('permission-denied', 'Active agent permission required.');
  return { ref, snap };
}
function agentBalances(data) {
  const float = Number.isSafeInteger(data?.floatBalancePaisa) ? data.floatBalancePaisa : 0;
  const commission = Number.isSafeInteger(data?.commissionBalancePaisa) ? data.commissionBalancePaisa : 0;
  return { float, commission };
}
function serializeTx(d) {
  const x = d.data();
  const amount = Number(x.amountPaisa || 0) / 100;
  const comm = Number(x.commissionPaisa || 0) / 100;
  return {
    id: d.id,
    type: x.type || 'Transaction',
    sign: x.type === 'PLAYER_DEPOSIT' ? '-' : '+',
    userId: x.profileId || '-',
    code: x.codeLabel || '-',
    amount,
    commEarned: comm,
    time: x.createdAt?.toDate ? x.createdAt.toDate().toLocaleString('en-GB') : '',
    title: x.type === 'PLAYER_DEPOSIT' ? `Deposit Commission (5%) • ID: ${x.profileId}` : `Withdrawal Commission (2%) • ID: ${x.profileId}`,
    sub: `On LKR ${amount.toLocaleString('en-US')} • ${x.createdAt?.toDate ? x.createdAt.toDate().toLocaleString('en-GB') : ''}`,
    amountText: `+${comm.toLocaleString('en-US')} LKR`,
    positive: true,
    isRequestCard: false
  };
}

// Authenticated account gets a stable 10-digit Profile ID; the browser cannot write wallet docs.
exports.ensurePlayerProfile = onCall(CALLABLE, async request => {
  const uid = requireUser(request);
  const mapRef = db.collection('userProfiles').doc(uid);
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = String(randomInt(1000000000, 10000000000));
    const playerRef = db.collection('players').doc(candidate);
    const result = await db.runTransaction(async tx => {
      const mapSnap = await tx.get(mapRef);
      if (mapSnap.exists) {
        const existing = String(mapSnap.get('profileId') || '');
        if (!/^\d{10}$/.test(existing)) throw new HttpsError('data-loss', 'Invalid profile mapping.');
        const existingPlayerRef = db.collection('players').doc(existing);
        const existingPlayer = await tx.get(existingPlayerRef);
        if (!existingPlayer.exists) {
          tx.create(existingPlayerRef, { uid, profileId: existing, registered: true, balancePaisa: 0, balance: 0, createdAt: FieldValue.serverTimestamp() });
        } else if (existingPlayer.get('uid') && existingPlayer.get('uid') !== uid) {
          throw new HttpsError('data-loss', 'Profile mapping owner does not match player wallet.');
        } else if (!existingPlayer.get('uid') || existingPlayer.get('registered') !== true) {
          tx.update(existingPlayerRef, { uid, profileId: existing, registered: true });
        }
        return existing;
      }
      const legacyQuery = db.collection('players').where('uid', '==', uid).limit(1);
      const legacy = await tx.get(legacyQuery);
      if (!legacy.empty) {
        const oldId = legacy.docs[0].id;
        if (!/^\d{10}$/.test(oldId)) throw new HttpsError('data-loss', 'Invalid legacy player ID.');
        tx.create(mapRef, { uid, profileId: oldId, migratedAt: FieldValue.serverTimestamp() });
        const oldPlayerRef = db.collection('players').doc(oldId);
        const oldPlayer = legacy.docs[0];
        if (oldPlayer.get('registered') !== true) tx.update(oldPlayerRef, { registered: true });
        return oldId;
      }
      const playerSnap = await tx.get(playerRef);
      if (playerSnap.exists) return null;
      tx.create(playerRef, { uid, profileId: candidate, registered: true, balancePaisa: 0, balance: 0, createdAt: FieldValue.serverTimestamp() });
      tx.create(mapRef, { uid, profileId: candidate, createdAt: FieldValue.serverTimestamp() });
      return candidate;
    });
    if (result) return { profileId: result };
  }
  throw new HttpsError('resource-exhausted', 'Could not allocate a profile ID. Try again.');
});

// Player withdrawal reserves funds and returns a one-time code. Only the hash is stored.
exports.requestWithdrawal = onCall(CALLABLE, async request => {
  const uid = requireUser(request);
  const requestId = validRequestId(request.data?.requestId);
  const amountPaisa = validPaisa(request.data?.amountPaisa, MIN_WITHDRAWAL_PAISA);
  const city = String(request.data?.city || '').trim().slice(0, 60);
  const agent = String(request.data?.agent || '').trim().slice(0, 100);
  if (!city || !agent) throw new HttpsError('invalid-argument', 'City and selected agent are required.');
  const code = `WD-${randomInt(100000, 1000000)}`;
  const codeHash = hashCode(code);
  return db.runTransaction(async tx => {
    const mapRef = db.collection('userProfiles').doc(uid);
    const mapSnap = await tx.get(mapRef);
    if (!mapSnap.exists) throw new HttpsError('failed-precondition', 'Player profile is not initialized.');
    const profileId = String(mapSnap.get('profileId') || '');
    if (!/^\d{10}$/.test(profileId)) throw new HttpsError('data-loss', 'Invalid profile mapping.');
    const playerRef = db.collection('players').doc(profileId);
    const reqRef = db.collection('withdrawalRequests').doc(requestId);
    const [playerSnap, prior] = await Promise.all([tx.get(playerRef), tx.get(reqRef)]);
    if (prior.exists) throw new HttpsError('already-exists', 'This withdrawal request was already submitted.');
    if (!playerSnap.exists || playerSnap.get('uid') !== uid) throw new HttpsError('permission-denied', 'Wallet owner mismatch.');
    const current = readBalancePaisa(playerSnap.data());
    if (current < amountPaisa) throw new HttpsError('failed-precondition', 'Insufficient wallet balance.');
    const next = current - amountPaisa;
    tx.update(playerRef, balanceFields(next));
    tx.create(reqRef, {
      uid, profileId, amountPaisa, city, agent, method: 'CASH_AGENT', codeHash,
      status: 'PENDING', expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), createdAt: FieldValue.serverTimestamp()
    });
    tx.create(ledgerDoc(playerRef, `withdraw_${requestId}`), {
      type: 'WITHDRAWAL_RESERVE', amountPaisa: -amountPaisa, balanceAfterPaisa: next,
      referenceId: requestId, createdAt: FieldValue.serverTimestamp()
    });
    return { ok: true, requestId, profileId, amountPaisa, balancePaisa: next, status: 'PENDING', withdrawalCode: code };
  });
});

// Agent dashboard data is read through a callable; localStorage is never authoritative.
exports.agentGetDashboard = onCall(CALLABLE, async request => {
  const uid = requireUser(request);
  const { ref, snap } = await requireActiveAgent(uid);
  const balances = agentBalances(snap.data());
  const txSnap = await db.collection('agentTransactions').where('agentUid', '==', uid).limit(40).get();
  const history = txSnap.docs.map(serializeTx).sort((a, b) => String(b.time).localeCompare(String(a.time)));
  const commSnap = await db.collection('agentCommissionRequests').where('agentUid', '==', uid).limit(20).get();
  const commRequests = commSnap.docs.map(d => ({
    isRequestCard: true, code: d.id, mobcashId: d.get('mobcashId') || '',
    amount: Number(d.get('amountPaisa') || 0) / 100,
    time: d.get('createdAt')?.toDate ? d.get('createdAt').toDate().toLocaleString('en-GB') : ''
  }));
  return { ok: true, floatBalancePaisa: balances.float, commissionBalancePaisa: balances.commission, history, commHistory: [...commRequests, ...history.map(x => ({ ...x, title: x.title, sub: x.sub, amountText: x.amountText }))] };
});

// Agent deposit: atomically debit agent float, credit player wallet and earn 5% commission.
exports.agentDepositPlayer = onCall(CALLABLE, async request => {
  const uid = requireUser(request);
  const requestId = validRequestId(request.data?.requestId);
  const profileId = String(request.data?.profileId || '');
  const amountPaisa = validPaisa(request.data?.amountPaisa);
  if (!/^\d{10}$/.test(profileId)) throw new HttpsError('invalid-argument', 'Invalid player Profile ID.');
  const agentRef = db.collection('agents').doc(uid);
  const playerRef = db.collection('players').doc(profileId);
  const txRef = db.collection('agentTransactions').doc(requestId);
  return db.runTransaction(async tx => {
    const [agentSnap, playerSnap, prior] = await Promise.all([tx.get(agentRef), tx.get(playerRef), tx.get(txRef)]);
    if (!agentSnap.exists || agentSnap.get('active') !== true) throw new HttpsError('permission-denied', 'Active agent permission required.');
    if (prior.exists) {
      if (prior.get('agentUid') !== uid) throw new HttpsError('already-exists', 'This transaction ID has already been used.');
      return { ok: true, duplicate: true, floatBalancePaisa: prior.get('floatAfterPaisa'), commissionBalancePaisa: prior.get('commissionAfterPaisa') };
    }
    if (!playerSnap.exists || playerSnap.get('registered') !== true) throw new HttpsError('not-found', 'This registered player ID was not found.');
    const { float, commission } = agentBalances(agentSnap.data());
    if (float < amountPaisa) throw new HttpsError('failed-precondition', 'Insufficient Mob Cash float. Ask the manager to top up the agent float.');
    const playerCurrent = readBalancePaisa(playerSnap.data());
    const playerNext = playerCurrent + amountPaisa;
    const commEarned = Math.round(amountPaisa * 500 / 10000);
    const floatNext = float - amountPaisa;
    const commNext = commission + commEarned;
    tx.update(playerRef, balanceFields(playerNext));
    tx.update(agentRef, {
      floatBalancePaisa: floatNext, floatBalance: floatNext / 100,
      commissionBalancePaisa: commNext, commissionBalance: commNext / 100,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(ledgerDoc(playerRef, `agent_deposit_${requestId}`), {
      type: 'AGENT_DEPOSIT', amountPaisa, balanceAfterPaisa: playerNext,
      actorUid: uid, referenceId: requestId, createdAt: FieldValue.serverTimestamp()
    });
    tx.create(txRef, {
      agentUid: uid, profileId, type: 'PLAYER_DEPOSIT', amountPaisa,
      commissionPaisa: commEarned, floatAfterPaisa: floatNext, commissionAfterPaisa: commNext,
      createdAt: FieldValue.serverTimestamp()
    });
    return { ok: true, floatBalancePaisa: floatNext, commissionBalancePaisa: commNext, playerBalancePaisa: playerNext };
  });
});

// Agent confirms a server-issued player withdrawal code; player funds were reserved at request time.
exports.agentPayWithdrawal = onCall(CALLABLE, async request => {
  const uid = requireUser(request);
  const profileId = String(request.data?.profileId || '');
  const amountPaisa = validPaisa(request.data?.amountPaisa, MIN_WITHDRAWAL_PAISA);
  const code = String(request.data?.code || '').trim().toUpperCase();
  if (!/^\d{10}$/.test(profileId) || !/^WD-\d{6}$/.test(code)) throw new HttpsError('invalid-argument', 'Invalid Profile ID or withdrawal code.');
  const { ref: agentRef } = await requireActiveAgent(uid);
  const matches = await db.collection('withdrawalRequests').where('profileId', '==', profileId).limit(50).get();
  const found = matches.docs.find(d => d.get('status') === 'PENDING' && d.get('codeHash') === hashCode(code) && d.get('amountPaisa') === amountPaisa);
  if (!found) throw new HttpsError('not-found', 'Withdrawal code, player ID or amount is incorrect, expired, or already used.');
  const reqRef = found.ref;
  const txId = `wdpay_${reqRef.id}`;
  const txRef = db.collection('agentTransactions').doc(txId);
  return db.runTransaction(async tx => {
    const [agentSnap, reqSnap, prior] = await Promise.all([tx.get(agentRef), tx.get(reqRef), tx.get(txRef)]);
    if (!agentSnap.exists || agentSnap.get('active') !== true) throw new HttpsError('permission-denied', 'Active agent permission required.');
    if (prior.exists) {
      if (prior.get('agentUid') !== uid) throw new HttpsError('failed-precondition', 'This withdrawal was already processed by another agent.');
      return { ok: true, duplicate: true, floatBalancePaisa: prior.get('floatAfterPaisa'), commissionBalancePaisa: prior.get('commissionAfterPaisa') };
    }
    if (!reqSnap.exists || reqSnap.get('status') !== 'PENDING' || reqSnap.get('codeHash') !== hashCode(code) || reqSnap.get('amountPaisa') !== amountPaisa) {
      throw new HttpsError('failed-precondition', 'Withdrawal request is no longer pending.');
    }
    const assignedAgentLabel = String(reqSnap.get('agent') || '');
    const activeAgentLabel = String(agentSnap.get('agentLabel') || '');
    if (!activeAgentLabel || assignedAgentLabel !== activeAgentLabel) {
      throw new HttpsError('permission-denied', 'This withdrawal request is assigned to a different agent.');
    }
    const expiresAt = reqSnap.get('expiresAt');
    if (expiresAt?.toMillis && expiresAt.toMillis() < Date.now()) {
      throw new HttpsError('deadline-exceeded', 'Withdrawal code has expired. Ask support to reject and refund the request.');
    }
    const { float, commission } = agentBalances(agentSnap.data());
    const commEarned = Math.round(amountPaisa * 200 / 10000);
    const floatNext = float + amountPaisa;
    const commNext = commission + commEarned;
    tx.update(agentRef, {
      floatBalancePaisa: floatNext, floatBalance: floatNext / 100,
      commissionBalancePaisa: commNext, commissionBalance: commNext / 100,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(reqRef, { status: 'PAID', paidByAgentUid: uid, paidAt: FieldValue.serverTimestamp() });
    tx.create(txRef, {
      agentUid: uid, profileId, type: 'PLAYER_WITHDRAWAL', amountPaisa,
      commissionPaisa: commEarned, floatAfterPaisa: floatNext, commissionAfterPaisa: commNext,
      createdAt: FieldValue.serverTimestamp()
    });
    return { ok: true, floatBalancePaisa: floatNext, commissionBalancePaisa: commNext };
  });
});

exports.agentRequestCommissionWithdrawal = onCall(CALLABLE, async request => {
  const uid = requireUser(request);
  const amountPaisa = validPaisa(request.data?.amountPaisa, 1000000); // Rs. 10,000
  const requestId = validRequestId(request.data?.requestId);
  const mobcashId = String(request.data?.mobcashId || '').trim().slice(0, 80);
  if (!mobcashId) throw new HttpsError('invalid-argument', 'Mobcash ID is required.');
  const agentRef = db.collection('agents').doc(uid);
  const reqRef = db.collection('agentCommissionRequests').doc(requestId);
  return db.runTransaction(async tx => {
    const [agentSnap, prior] = await Promise.all([tx.get(agentRef), tx.get(reqRef)]);
    if (!agentSnap.exists || agentSnap.get('active') !== true) throw new HttpsError('permission-denied', 'Active agent permission required.');
    if (prior.exists) throw new HttpsError('already-exists', 'Request already submitted.');
    const { float, commission } = agentBalances(agentSnap.data());
    if (commission < amountPaisa) throw new HttpsError('failed-precondition', 'Insufficient commission balance.');
    const next = commission - amountPaisa;
    tx.update(agentRef, { commissionBalancePaisa: next, commissionBalance: next / 100, updatedAt: FieldValue.serverTimestamp() });
    tx.create(reqRef, { agentUid: uid, mobcashId, amountPaisa, status: 'PENDING', createdAt: FieldValue.serverTimestamp() });
    return { ok: true, requestId, commissionBalancePaisa: next };
  });
});

// Admin-only float funding; no browser-side arbitrary balance top-up.
exports.adminTopUpAgentFloat = onCall(CALLABLE, async request => {
  const adminUid = requireAdmin(request);
  const targetUid = String(request.data?.agentUid || '');
  const amountPaisa = validPaisa(request.data?.amountPaisa);
  const requestId = validRequestId(request.data?.requestId);
  if (!targetUid) throw new HttpsError('invalid-argument', 'Agent UID is required.');
  const agentRef = db.collection('agents').doc(targetUid);
  const logRef = db.collection('agentTransactions').doc(`topup_${requestId}`);
  return db.runTransaction(async tx => {
    const [agentSnap, prior] = await Promise.all([tx.get(agentRef), tx.get(logRef)]);
    if (!agentSnap.exists || agentSnap.get('active') !== true) throw new HttpsError('not-found', 'Active agent not found.');
    if (prior.exists) {
      if (prior.get('actorUid') !== adminUid) throw new HttpsError('already-exists', 'This top-up request ID has already been used.');
      return { ok: true, duplicate: true, floatBalancePaisa: prior.get('floatAfterPaisa') };
    }
    const { float, commission } = agentBalances(agentSnap.data());
    const next = float + amountPaisa;
    tx.update(agentRef, { floatBalancePaisa: next, floatBalance: next / 100, commissionBalancePaisa: commission, commissionBalance: commission / 100, updatedAt: FieldValue.serverTimestamp() });
    tx.create(logRef, { agentUid: targetUid, type: 'ADMIN_FLOAT_TOPUP', amountPaisa, commissionPaisa: 0, floatAfterPaisa: next, commissionAfterPaisa: commission, actorUid: adminUid, createdAt: FieldValue.serverTimestamp() });
    return { ok: true, floatBalancePaisa: next };
  });
});

// Legacy admin functions retained for controlled/manual workflows.
exports.adminCreditWallet = onCall(CALLABLE, async request => {
  const adminUid = requireAdmin(request);
  const profileId = String(request.data?.profileId || '');
  const amountPaisa = validPaisa(request.data?.amountPaisa);
  const requestId = validRequestId(request.data?.requestId);
  if (!/^\d{10}$/.test(profileId)) throw new HttpsError('invalid-argument', 'Invalid profile ID.');
  const playerRef = db.collection('players').doc(profileId);
  return db.runTransaction(async tx => {
    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists) throw new HttpsError('not-found', 'Player not found.');
    const entryRef = ledgerDoc(playerRef, `admin_deposit_${requestId}`);
    const prior = await tx.get(entryRef);
    if (prior.exists) return { ok: true, duplicate: true };
    const next = readBalancePaisa(playerSnap.data()) + amountPaisa;
    tx.update(playerRef, balanceFields(next));
    tx.create(entryRef, { type: 'ADMIN_DEPOSIT_CREDIT', amountPaisa, balanceAfterPaisa: next, actorUid: adminUid, referenceId: requestId, createdAt: FieldValue.serverTimestamp() });
    return { ok: true, balancePaisa: next };
  });
});

exports.adminResolveWithdrawal = onCall(CALLABLE, async request => {
  const adminUid = requireAdmin(request);
  const requestId = validRequestId(request.data?.requestId);
  const decision = request.data?.decision;
  if (!['APPROVE', 'REJECT'].includes(decision)) throw new HttpsError('invalid-argument', 'Decision must be APPROVE or REJECT.');
  const reqRef = db.collection('withdrawalRequests').doc(requestId);
  return db.runTransaction(async tx => {
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) throw new HttpsError('not-found', 'Withdrawal request not found.');
    if (reqSnap.get('status') !== 'PENDING') return { ok: true, duplicate: true, status: reqSnap.get('status') };
    const profileId = String(reqSnap.get('profileId'));
    const playerRef = db.collection('players').doc(profileId);
    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists) throw new HttpsError('not-found', 'Player wallet not found.');
    let next = readBalancePaisa(playerSnap.data());
    if (decision === 'REJECT') {
      next += reqSnap.get('amountPaisa');
      tx.update(playerRef, balanceFields(next));
      tx.create(ledgerDoc(playerRef, `withdraw_refund_${requestId}`), { type: 'WITHDRAWAL_REFUND', amountPaisa: reqSnap.get('amountPaisa'), balanceAfterPaisa: next, referenceId: requestId, actorUid: adminUid, createdAt: FieldValue.serverTimestamp() });
    }
    tx.update(reqRef, { status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', resolvedBy: adminUid, resolvedAt: FieldValue.serverTimestamp() });
    return { ok: true, status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', balancePaisa: next };
  });
});
