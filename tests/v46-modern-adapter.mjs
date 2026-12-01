import assert from 'node:assert/strict';
import { adaptLegacyHandler } from '../netlify/lib/modern-adapter.mjs';
const fn = adaptLegacyHandler(async event => {
  assert.equal(event.httpMethod,'POST');
  assert.equal(event.headers.authorization,'Bearer testtoken');
  assert.equal(event.body, '{"role":"manager"}');
  assert.deepEqual(event.queryStringParameters,{test:'1'});
  return {statusCode:201,headers:{'X-Custom':'works'},body:JSON.stringify({ok:true})};
});
let response=await fn(new Request('https://example.netlify.app/.netlify/functions/admin-update-role?test=1',{method:'POST',headers:{authorization:'Bearer testtoken','Content-Type':'application/json'},body:'{"role":"manager"}'}));
assert.equal(response.status,201);
assert.equal(response.headers.get('x-custom'),'works');
assert.deepEqual(await response.json(),{ok:true});
response=await adaptLegacyHandler(async event=>({statusCode:204,body:''}))(new Request('https://example.com/x',{method:'OPTIONS'}));
assert.equal(response.status,204);
assert.equal(await response.text(),'');
for (const name of ['admin-update-role','chat','delete-agents','hiring-accounts','training-addon']) {
  const mod=await import(`../netlify/functions/${name}.mjs`);
  assert.equal(typeof mod.default,'function');
  const res=await mod.default(new Request(`https://example.com/.netlify/functions/${name}`,{method:'GET'}));
  assert.equal(res.status,405,`GET should not be allowed for ${name}`);
}
console.log('Modern Netlify request/response adapter and 5 migrated handlers passed');
