'use strict';

const {isIP} = require('node:net');
const {createHash} = require('node:crypto');

const DAY = 86400000;
const MYT = 8 * 60 * 60 * 1000;
const RETENTION_DAYS = 7;
const PAGE_SIZE = 50;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const SITES = new Set(['https://azobss.com', 'https://www.azobss.com']);
const visitCollection = db => db.collection('siteActivityVisits');
const dayInMyt = ms => new Date(ms + MYT).toISOString().slice(0, 10);
const startOf = date => Date.parse(`${date}T00:00:00+08:00`);

function clientIp(headers) {
  for (const candidate of [headers['cf-connecting-ip'], headers['true-client-ip'], String(headers['x-forwarded-for'] || '').split(',').at(-1)]) {
    const value = String(candidate || '').trim().replace(/^::ffff:/i, '');
    if (isIP(value)) return value;
  }
  return '';
}

async function purgeOldVisits(db, before) {
  const expired = await visitCollection(db).where('firstSeenAtMs', '<', before).orderBy('firstSeenAtMs').limit(300).get();
  if (expired.empty) return 0;
  const batch = db.batch();
  for (const doc of expired.docs) batch.delete(doc.ref);
  await batch.commit();
  return expired.size;
}

function groupVisits(visitors) {
  const groups = new Map();
  for (const doc of visitors) {
    const row = doc.data();
    const ip = row.ip || '';
    const key = ip ? JSON.stringify([row.uid || '', ip]) : doc.id;
    let group = groups.get(key);
    if (!group) {
      group = {ip, username: row.username || '', signedIn: Boolean(row.uid), times: []};
      groups.set(key, group);
    }
    // Keep the oldest record as the cursor when a new visit joins this group.
    group.id = doc.id;
    group.times.push(row.firstSeenAtMs);
  }
  return [...groups.values()];
}

function createSiteActivity({getDb, getIdentity, getAdminIdentity, getAdminUids, readJson, send, rateLimit, now = Date.now}) {
  let nextCleanup = 0;
  const reply = (res, status, body) => send(res, status, JSON.stringify(body), 'application/json', {'Cache-Control': 'private, no-store'});

  return async function siteActivity(req, res, parsed) {
    const visit = parsed.pathname === '/api/site-activity/visit';
    if (req.method !== (visit ? 'POST' : 'GET')) return reply(res, 405, {ok: false, error: 'method_not_allowed'});
    if (visit && !SITES.has(req.headers.origin)) return reply(res, 403, {ok: false, error: 'site_required'});
    if (rateLimit(req, res, visit ? 'site-activity-visit' : 'site-activity-admin', visit ? 100 : 60, 60000)) return;

    try {
      let admin;
      if (!visit) {
        if (!/^Bearer\s+\S+/i.test(String(req.headers.authorization || ''))) {
          return reply(res, 401, {ok: false, error: 'admin_login_required'});
        }
        admin = await getAdminIdentity(req, parsed);
        if (!admin?.isAdmin || !admin.uid || admin.uid === 'api-secret') {
          return reply(res, 403, {ok: false, error: 'admin_required'});
        }
      }
      const db = getDb();
      if (!db) return reply(res, 503, {ok: false, error: 'activity_unavailable'});
      const at = now(), today = dayInMyt(at), oldest = startOf(today) - (RETENTION_DAYS - 1) * DAY;
      if (at >= nextCleanup) {
        nextCleanup = at + 30 * 60 * 1000;
        purgeOldVisits(db, oldest).then(deleted => {
          if (deleted === 300) nextCleanup = Math.min(nextCleanup, now() + 60000);
        }).catch(() => {});
      }

      if (visit) {
        const body = await readJson(req).catch(() => null);
        if (typeof body?.browser !== 'string' || !UUID.test(body.browser)) {
          return reply(res, 400, {ok: false, error: 'invalid_browser'});
        }
        const identity = req.headers.authorization ? await getIdentity(req) : null;
        if (req.headers.authorization && !identity?.uid) return reply(res, 401, {ok: false, error: 'invalid_session'});
        const ref = visitCollection(db).doc(`${today}_${createHash('sha256').update(body.browser).digest('hex')}`);
        const username = String(identity?.username || '').slice(0, 100);
        const uid = identity?.uid || '';
        const visitData = {firstSeenAtMs: at, ip: clientIp(req.headers), uid, username};
        await db.runTransaction(async tx => {
          const existing = await tx.get(ref);
          if (identity?.isAdmin) {
            const excluded = {uid, username: '', ip: '', excludedAdmin: true};
            if (!existing.exists) tx.create(ref, {firstSeenAtMs: at, ...excluded});
            else if (!existing.get('uid') || existing.get('uid') === uid || existing.get('excludedAdmin')) tx.update(ref, excluded);
            return;
          }
          if (!existing.exists) tx.create(ref, visitData);
          else if (uid && existing.get('excludedAdmin')) tx.update(ref, {...visitData, excludedAdmin: false});
          else if (uid && (existing.get('uid') !== uid || existing.get('username') !== username)) tx.update(ref, {uid, username});
        });
        return reply(res, 200, {ok: true, day: today});
      }

      const {date = today, kind = 'visits', cursor, summary, group} = parsed.query || {};
      const start = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? startOf(date) : NaN;
      if (!Number.isFinite(start) || dayInMyt(start) !== date || start < oldest || start > startOf(today) || !['visits', 'signups'].includes(kind)) {
        return reply(res, 400, {ok: false, error: 'invalid_activity_date'});
      }
      const end = start + DAY;
      const visits = visitCollection(db).where('firstSeenAtMs', '>=', start).where('firstSeenAtMs', '<', end).orderBy('firstSeenAtMs', 'desc');
      const signups = db.collection('users').where('createdAt', '>=', new Date(start)).where('createdAt', '<', new Date(end)).orderBy('createdAt', 'desc');
      const visitDetails = kind === 'visits' && summary !== '1';
      const [visitPage, signupCount, knownAdmins] = await Promise.all([
        (visitDetails ? visits : visits.select('uid', 'excludedAdmin')).get(),
        signups.count().get(),
        getAdminUids()
      ]);
      const adminUids = new Set([admin.uid, ...knownAdmins]);
      const isVisitor = doc => !doc.get('excludedAdmin') && !adminUids.has(doc.get('uid'));
      const visitors = visitPage.docs.filter(isVisitor);
      const totals = {visits: visitors.length, signups: signupCount.data().count};
      if (summary === '1') return reply(res, 200, {ok: true, date, today, oldest: dayInMyt(oldest), totals});

      if (cursor && (typeof cursor !== 'string' || !/^[a-zA-Z0-9_.-]{1,170}$/.test(cursor))) {
        return reply(res, 400, {ok: false, error: 'invalid_cursor'});
      }
      if (visitDetails && group === 'account-ip') {
        const groups = groupVisits(visitors);
        const pivot = cursor ? groups.findIndex(row => row.id === cursor) : -1;
        if (cursor && pivot === -1) return reply(res, 400, {ok: false, error: 'invalid_cursor'});
        const endIndex = pivot + 1 + PAGE_SIZE;
        const items = groups.slice(pivot + 1, endIndex).map(({id, ...item}) => item);
        return reply(res, 200, {ok: true, date, today, oldest: dayInMyt(oldest), totals, items, grouped: true,
          next: groups.length > endIndex ? groups[endIndex - 1].id : ''});
      }
      let page;
      if (visitDetails) {
        const pivotIndex = cursor ? visitPage.docs.findIndex(doc => doc.id === cursor) : -1;
        if (cursor && pivotIndex === -1) return reply(res, 400, {ok: false, error: 'invalid_cursor'});
        page = (cursor ? visitPage.docs.slice(pivotIndex + 1).filter(isVisitor) : visitors).slice(0, PAGE_SIZE + 1);
      } else {
        let rows = signups;
        if (cursor) {
          const pivot = await db.collection('users').doc(cursor).get();
          const timestamp = pivot.get('createdAt')?.toMillis?.();
          if (!pivot.exists || !Number.isFinite(timestamp) || timestamp < start || timestamp >= end) {
            return reply(res, 400, {ok: false, error: 'invalid_cursor'});
          }
          rows = rows.startAfter(pivot);
        }
        page = (await rows.limit(PAGE_SIZE + 1).get()).docs;
      }
      const docs = page.slice(0, PAGE_SIZE);
      const items = docs.map(doc => {
        const row = doc.data();
        return kind === 'visits'
          ? {atMs: row.firstSeenAtMs, ip: row.ip || '', username: row.username || '', signedIn: Boolean(row.uid)}
          : {atMs: row.createdAt.toMillis(), username: row.usernameKey || row.username || doc.id, verified: row.emailVerified === true || row.verified === true};
      });
      return reply(res, 200, {ok: true, date, today, oldest: dayInMyt(oldest), totals, items, next: page.length > PAGE_SIZE ? docs.at(-1).id : ''});
    } catch (_) {
      return reply(res, 503, {ok: false, error: 'activity_unavailable'});
    }
  };
}

module.exports = {createSiteActivity, purgeOldVisits};
