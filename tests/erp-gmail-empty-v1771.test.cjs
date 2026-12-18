'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createGmail} = require('../lib/azobss-erp-gmail.cjs');

test('Gmail empty supplier label accepts a real HTTP 204 response', async () => {
  const gmail = createGmail({
    getToken: async () => 'synthetic-access-token',
    labelId: 'Label_161',
    mailboxKey: 'fixture-mailbox',
    request: async (url, options) => {
      const request = new URL(url);
      assert.equal(request.pathname, '/gmail/v1/users/me/messages');
      assert.equal(request.searchParams.get('labelIds'), 'Label_161');
      assert.equal(options.headers.Authorization, 'Bearer synthetic-access-token');
      return new Response(null, {status:204});
    }
  });
  assert.deepEqual(await gmail.list({days:30}), {messages:[],nextPageToken:''});
});
