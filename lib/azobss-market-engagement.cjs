'use strict';

const {createHash} = require('node:crypto');

const listingId = /^[a-zA-Z0-9_-]{1,100}$/;
const visitorId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const statsRef = (db, id) => db.collection('marketEngagement').doc(id);
const likeRef = (ref, uid) => ref.collection('likes').doc(createHash('sha256').update(uid).digest('hex'));

// The server determines the Malaysian business day. Keep old lifetime totals
// and browser timestamps; store only the latest day per browser and account.
const marketDay = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const normalized = value => String(value || '').trim().toLowerCase();
function excludedViewer(listing, identity) {
  if (!identity) return false;
  if (identity.isAdmin || normalized(identity.role) === 'admin') return true;
  if ([listing.sellerUid, listing.ownerUid].includes(identity.uid)) return true;
  const email = normalized(identity.authEmail || identity.email);
  return Boolean(email && email === normalized(listing.sellerEmail));
}

async function dailyView(db, ref, browserId, identity, now) {
  const browser = ref.collection('viewers').doc(browserId);
  const account = identity && ref.collection('viewerAccounts').doc(createHash('sha256').update(identity.uid).digest('hex'));
  return db.runTransaction(async tx => {
    const [listingDoc, stats, visit, user] = await Promise.all([
      tx.get(db.collection('marketListings').doc(ref.id)), tx.get(ref),
      tx.get(browser), account ? tx.get(account) : null
    ]);
    const listing = listingDoc.data();
    if (listing?.status !== 'active') return null;
    const ms = now(), day = marketDay(ms);
    const previous = visit.data();
    const legacy = !previous?.lastDay && Number.isFinite(previous?.createdAtMs) && marketDay(previous.createdAtMs) === day;
    const seen = previous?.lastDay === day || legacy;
    const guest = seen && previous?.guestCounted === true;
    const signedSeen = user?.data()?.lastDay === day;
    const excluded = excludedViewer(listing, identity);
    let views = count(stats.data()?.views);
    let delta = 0;
    if (!account) {
      if (!seen) delta = 1;
    } else {
      // A sign-in on an open listing can claim a guest visit. Only undo a
      // provisional guest count from this version and day, never a legacy view.
      if (guest && (excluded || signedSeen)) delta = -1;
      if (!excluded && !signedSeen && !guest && !legacy) delta = 1;
    }
    const daily = ref.collection('days').doc(day);
    const total = delta ? count((await tx.get(daily)).data()?.views) : 0;
    if (account && !excluded && !signedSeen) tx.set(account, {lastDay: day});
    if ((!seen && !excluded) || (guest && account)) {
      tx.set(browser, {createdAtMs: previous?.createdAtMs || ms, lastDay: day, guestCounted: !account}, {merge: true});
    }
    if (delta && (delta > 0 || total > 0)) {
      views = Math.max(0, views + delta);
      tx.set(ref, {views}, {merge: true});
      tx.set(daily, {views: total + delta}, {merge: true});
    }
    return {views, day};
  });
}

function createMarketEngagement({getDb, getIdentity, readJson, send, rateLimit, now = Date.now}) {
  const json = (res, status, body) => send(res, status, JSON.stringify(body), 'application/json', {'Cache-Control': 'no-store'});

  return async function marketEngagement(req, res, query) {
    const read = req.method === 'GET';
    const write = req.method === 'POST';
    if (!read && !write) return json(res, 405, {ok: false, error: 'method_not_allowed'});
    if (rateLimit(req, res, read ? 'market-engagement-read' : 'market-engagement-write', read ? 60 : 35, 60000)) return;
    const db = getDb();
    if (!db) return json(res, 503, {ok: false, error: 'engagement_unavailable'});

    try {
      if (read) {
        const ids = typeof query?.ids === 'string' ? [...new Set(query.ids.split(','))] : [];
        if (!ids.length || ids.length > 50 || ids.some(id => !listingId.test(id))) {
          return json(res, 400, {ok: false, error: 'invalid_listings'});
        }
        const uid = req.headers.authorization ? (await getIdentity(req))?.uid : null;
        const refs = ids.map(id => statsRef(db, id));
        const likes = uid ? refs.map(ref => likeRef(ref, uid)) : [];
        const snapshots = await db.getAll(...refs, ...likes);
        return json(res, 200, {ok: true, items: ids.map((id, index) => {
          const stats = snapshots[index].data();
          return {id, views: count(stats?.views), likes: count(stats?.likes), liked: snapshots[ids.length + index]?.exists === true};
        })});
      }

      const body = await readJson(req).catch(() => null);
      if (typeof body?.id !== 'string' || !listingId.test(body.id)) {
        return json(res, 400, {ok: false, error: 'invalid_listing'});
      }
      const view = body.action === 'view';
      const like = body.action === 'like';
      if (!(view && typeof body.visitor === 'string' && visitorId.test(body.visitor)) && !(like && typeof body.liked === 'boolean')) {
        return json(res, 400, {ok: false, error: 'invalid_action'});
      }
      const identity = req.headers.authorization ? await getIdentity(req) : null;
      if ((like || req.headers.authorization) && !identity?.uid) return json(res, 401, {ok: false, error: 'login_required'});
      const ref = statsRef(db, body.id);
      if (view) {
        const result = await dailyView(db, ref, body.visitor, identity, now);
        if (!result) return json(res, 404, {ok: false, error: 'listing_unavailable'});
        return json(res, 200, {ok: true, id: body.id, ...result});
      }
      const member = likeRef(ref, identity.uid);
      const field = 'likes';
      const enabled = body.liked;
      const value = await db.runTransaction(async tx => {
        const [listing, current, previous] = await Promise.all([
          tx.get(db.collection('marketListings').doc(body.id)), tx.get(ref), tx.get(member)
        ]);
        if (listing.data()?.status !== 'active') return null;
        const currentCount = count(current.data()?.[field]);
        if (previous.exists === enabled) return currentCount;
        const next = Math.max(0, currentCount + (enabled ? 1 : -1));
        if (enabled) tx.create(member, {createdAtMs: Date.now()});
        else tx.delete(member);
        tx.set(ref, {[field]: next}, {merge: true});
        return next;
      });
      if (value === null) return json(res, 404, {ok: false, error: 'listing_unavailable'});
      return json(res, 200, {ok: true, id: body.id, likes: value, liked: enabled});
    } catch (_) {
      return json(res, 503, {ok: false, error: 'engagement_unavailable'});
    }
  };
}

module.exports = {createMarketEngagement};
