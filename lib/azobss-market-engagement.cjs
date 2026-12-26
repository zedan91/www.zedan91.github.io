'use strict';

const {createHash} = require('node:crypto');

const listingId = /^[a-zA-Z0-9_-]{1,100}$/;
const visitorId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const statsRef = (db, id) => db.collection('marketEngagement').doc(id);
const likeRef = (ref, uid) => ref.collection('likes').doc(createHash('sha256').update(uid).digest('hex'));

function createMarketEngagement({getDb, getIdentity, readJson, send, rateLimit}) {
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
      const uid = like ? (await getIdentity(req))?.uid : null;
      if (like && !uid) return json(res, 401, {ok: false, error: 'login_required'});

      const ref = statsRef(db, body.id);
      const member = view ? ref.collection('viewers').doc(body.visitor) : likeRef(ref, uid);
      const field = view ? 'views' : 'likes';
      const enabled = view || body.liked;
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
      return json(res, 200, {ok: true, id: body.id, [field]: value, ...(like ? {liked: enabled} : {})});
    } catch (_) {
      return json(res, 503, {ok: false, error: 'engagement_unavailable'});
    }
  };
}

module.exports = {createMarketEngagement};
