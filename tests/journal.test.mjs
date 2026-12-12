import test from 'node:test';
import assert from 'node:assert/strict';
import {createJournal} from '../src/journal.mjs';
import {bodies} from '../src/catalog.mjs';

test('old records and unknown future entries survive saving and a separate tab',()=>{
  const key = 'astra:aurora:1', db = new Map();
  const storage = ()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
  const old = {id:'blue',position:[1,2,3],tick:71,version:'0.1.0'};
  db.set(key,JSON.stringify([old,old,null,{...old,id:'future'},{...old,tick:-2,id:'hole'}]));
  const a = createJournal(bodies,storage), b = createJournal(bodies,storage);
  assert.deepEqual(a.records,[old]);
  a.save([{...old,id:'belt'}]);
  b.save([{...old,id:'hole'}]);
  assert.deepEqual(JSON.parse(db.get(key)).map(r=>r.id),['blue','future','belt','hole']);
  db.set(key,'{bad');
  const recovered = createJournal(bodies,storage);
  recovered.save([old]);
  assert.equal(db.get(key+':damaged'),'{bad');
  assert.deepEqual(createJournal(bodies,storage).records,[old]);
});
test('in-memory journal and bounded trail tolerate unavailable storage',()=>{
  const book = createJournal(bodies,()=>{throw Error('blocked');});
  book.save([]);
  assert.equal(book.persistent,false);
  for(let i=0;i<1000;i++) book.sample({tick:i*30,position:[i,2,3],recoveries:0});
  book.sample({tick:30000,position:[0,0,0],recoveries:1});
  assert.equal(book.trail.length,512);
  assert.equal(book.trail.at(-2),null);
  book.flush();
});
