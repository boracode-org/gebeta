import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,lstatSync,existsSync} from 'node:fs';
import {join,dirname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../games');
const names=['haiku-r1','haiku-r2','haiku-r3','haiku-r4','haiku-r5','inkpi2-r1','opus-r1','opus-r2','opus-r3','q4cc-r1','q4pi-r1','q4pilora-r1','q4pilora-r2','sonnet-r1','sonnet-r2','sonnet-r3'];
function files(path,prefix=''){
  return readdirSync(path).flatMap(name=>{const stat=lstatSync(join(path,name));assert.ok(!stat.isSymbolicLink());return stat.isDirectory()?files(join(path,name),prefix+name+'/'):[prefix+name];});
}
for(const name of names)test(name+' is a closed public runtime',()=>{
  const folder=join(root,name);assert.ok(existsSync(join(folder,'index.html')));
  const list=files(folder);let bytes=0;
  for(const rel of list){
    assert.match(rel,/^(?:[A-Za-z0-9_-]+\/)*(?:[A-Za-z0-9_.-]+\.(?:js|html|css)|THREE-LICENSE\.txt|VENDOR-NOTICES\.txt|manifest\.json)$/);
    assert.doesNotMatch(rel,/(?:test|requests|trace|server|receipt|grade|\.env|font)/i);
    const path=join(folder,rel),data=readFileSync(path);bytes+=data.length;
    if(rel==='vendor/three.module.min.js'){
      assert.equal(createHash('sha256').update(data).digest('hex'),'08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7');continue;
    }
    if(rel.endsWith('.txt'))continue;
    const text=data.toString('utf8');
    assert.doesNotMatch(text,/\/Users\/|\/home\/|\/var\/lib\/|api[_-]?key|sendBeacon|XMLHttpRequest|WebSocket|EventSource|serviceWorker/);
    assert.doesNotMatch(text,/https?:\/\/(?!www\.w3\.org\/2000\/svg)|@import\b/);
    for(const match of text.matchAll(/(?:src|href)=["']([^"']+)["']|\bfrom\s+["']([^"']+)["']|url\(["']?([^)'"\s]+)["']?\)/g)){
      const ref=match[1]||match[2]||match[3];
      if(ref.startsWith('data:')||ref.startsWith('$')||ref.includes(' + '))continue;
      const target=resolve(dirname(path),ref);assert.ok(target.startsWith(folder+sep),rel+': '+ref);assert.ok(existsSync(target),rel+': '+ref);
    }
    if(rel.endsWith('.js')&&process.env.GEBETA_SOURCE){
      assert.deepEqual(data,readFileSync(join(process.env.GEBETA_SOURCE,name,rel)),name+'/'+rel+' unchanged');
    }
    if(/\.(?:html|css)$/.test(rel)&&process.env.GEBETA_SOURCE){
      let original=readFileSync(join(process.env.GEBETA_SOURCE,name,rel),'utf8');
      if(rel.endsWith('.css'))original=original.replace(/@font-face\s*\{[^}]*\}\r?\n/g,'');
      if(rel.endsWith('.html'))original=original.replace(/<link rel="preload" href="vendor\/fonts\/NotoSansEthiopic\.woff2"[^>]*>\r?\n/g,'');
      const digest=value=>createHash('sha256').update(value.trimEnd()).digest('hex');
      assert.equal(digest(text),digest(original),name+'/'+rel+' has only font omission and terminal whitespace changes');
    }
    if(rel.endsWith('manifest.json'))assert.deepEqual(JSON.parse(text).assets,[]);
  }
  assert.match(readFileSync(join(folder,'vendor/THREE-LICENSE.txt'),'utf8'),/2010-2024 three\.js authors/i);
  assert.match(readFileSync(join(folder,'vendor/THREE-LICENSE.txt'),'utf8'),/Permission is hereby granted/);
  console.log(name+': '+list.length+' files, '+bytes+' bytes');
});
