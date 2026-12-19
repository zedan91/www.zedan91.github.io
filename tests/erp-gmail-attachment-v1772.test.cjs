'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createGmail} = require('../lib/azobss-erp-gmail.cjs');

test('Gmail opaque long attachment IDs support listing and verified byte retrieval', async () => {
  const bytes = Buffer.from('%PDF-1.4\nSynthetic QA\n');
  const attachmentId = 'A'.repeat(404);
  const messageId = 'example123';
  const message = {id:messageId,labelIds:['Label_161'],internalDate:'1766000000000',
    payload:{mimeType:'multipart/mixed',headers:[],parts:[{partId:'1',mimeType:'application/pdf',
      filename:'test.pdf',body:{size:bytes.length,attachmentId}}]}};
  const gmail = createGmail({getToken:async()=> 'fixture-token',labelId:'Label_161',mailboxKey:'qa-mailbox',
    request:async(url)=>{
      const route = new URL(url).pathname;
      if (route.endsWith('/messages')) return Response.json({messages:[{id:messageId}]});
      if (route.endsWith('/messages/'+messageId)) return Response.json(message);
      assert.equal(route,'/gmail/v1/users/me/messages/'+messageId+'/attachments/'+attachmentId);
      return Response.json({size:bytes.length,data:bytes.toString('base64url')});
    }});
  const results=await gmail.list({days:90});
  assert.deepEqual(results.messages[0].parts,[{partId:'1',name:'test.pdf',mime:'application/pdf',size:bytes.length}]);
  const actual=await gmail.getAttachment(messageId,'1');
  assert.deepEqual(actual.bytes,bytes);
  assert.equal(actual.name,'test.pdf');
});

test('Gmail rejects invalid opaque attachment IDs without requesting an unsafe path', async () => {
  const messageId='example123';
  const gmail=createGmail({getToken:async()=> 'fixture-token',labelId:'Label_161',mailboxKey:'qa-mailbox',request:async(url)=>{
    const route=new URL(url).pathname;
    if (route.endsWith('/messages')) return Response.json({messages:[{id:messageId}]});
    assert.equal(route,'/gmail/v1/users/me/messages/'+messageId);
    return Response.json({id:messageId,labelIds:['Label_161'],payload:{parts:[{partId:'1',mimeType:'application/pdf',filename:'test.pdf',body:{size:50,attachmentId:'../invalid-path'}}]}});
  }});
  assert.deepEqual((await gmail.list()).messages,[]);
  await assert.rejects(gmail.getAttachment(messageId,'1'),/Supported attachment not found/);
});
