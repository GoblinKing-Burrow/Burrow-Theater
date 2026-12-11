import test from 'node:test';
import assert from 'node:assert/strict';
import { mountControl as mountTheaterControl } from '../ui/control.js';
import { mountSettings, settingsSections } from '../ui/settings.js';

class FakeNode {
  constructor(tag='#text',text='',namespaceURI='http://www.w3.org/1999/xhtml'){this.tagName=tag.toUpperCase();this.namespaceURI=namespaceURI;this.children=[];this.attributes=new Map();this.listeners=new Map();this.parentNode=null;this._text=text;this.value='';this.disabled=false;this.hidden=false;this.className='';this.checked=false;this.style={setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}};}
  append(...nodes){for(const value of nodes){if(value==='')continue;const child=typeof value==='string'?new FakeNode('#text',value):value;child.parentNode=this;this.children.push(child);}}
  get firstElementChild(){return this.children.find(n=>n.tagName!=='#TEXT')||null;}
  get classList(){return {contains:name=>this.className.split(' ').includes(name)}}
  prepend(...nodes){const tail=[...this.children];this.children=[];this.append(...nodes,...tail);}
  replaceWith(node){if(!this.parentNode)return;const parent=this.parentNode;parent.children=parent.children.map(n=>n===this?node:n);node.parentNode=parent;this.parentNode=null;}
  querySelectorAll(selector){if(selector.startsWith(':scope > '))return this.children.filter(n=>selector.split(',').some(part=>n.className.split(' ').includes(part.trim().replace(':scope > .',''))));return descendants(this).slice(1).filter(n=>selector.startsWith('.')?n.className.split(' ').includes(selector.slice(1)):n.tagName===selector.toUpperCase());}
  replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes);}
  setAttribute(k,v){this.attributes.set(k,String(v));if(k==='type')this.type=String(v);if(k==='id')this.id=String(v);}
  addEventListener(k,v){this.listeners.set(k,v);}
  removeEventListener(k,v){if(this.listeners.get(k)===v)this.listeners.delete(k);}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this);this.parentNode=null;}
  querySelector(selector){const all=descendants(this).slice(1);if(selector.startsWith('.'))return all.find(x=>x.className.split(' ').includes(selector.slice(1)))||null;return all.find(x=>x.tagName===selector.toUpperCase())||null;}
  setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}
  scrollTo(){} click(){} focus(){document.activeElement=this;} reportValidity(){return true;}
  set textContent(v){this._text=String(v);this.children=[];} get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
}
const descendants=node=>[node,...node.children.flatMap(descendants)];
const documentFixture={createElement:tag=>new FakeNode(tag),createElementNS:(namespaceURI,tag)=>new FakeNode(tag,'',namespaceURI),createTextNode:text=>new FakeNode('#text',text)};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test.beforeEach(()=>{globalThis.document=documentFixture;globalThis.requestAnimationFrame=(fn)=>fn();globalThis.confirm=()=>true;globalThis.prompt=()=>null;});
const controlCleanups=[];
const mountControl=context=>{const teardown=mountTheaterControl(context);let mounted=true;const cleanup=()=>{if(mounted){mounted=false;teardown()}};controlCleanups.push(cleanup);return cleanup};
test.afterEach(()=>{for(const cleanup of controlCleanups.splice(0))cleanup();delete globalThis.document;delete globalThis.requestAnimationFrame;delete globalThis.confirm;delete globalThis.prompt;});

const bootstrap={ok:true,operatorProfile:{name:'Rob',profile:'# Player\nLikes goblin theater.'},forgeImages:{available:true},operator:{name:'Rob',avatar:'R'},models:[{connectionId:'local',model:'stheno',provider:'ollama'}],roles:[{id:'house-goblin',name:'House Goblin',soul:'# SOUL\nA charismatic host.',avatar:'H',allowForgeImages:false}],conversations:[]};

for (const section of ['profile', 'roles']) {
  test(`${section} prompt editor saves and reloads complete text beyond its former character cap`, async () => {
    const root = new FakeNode('div');
    let saved = structuredClone(bootstrap);
    const key = section === 'profile' ? 'profile' : 'soul';
    // Boundary probes for the removed caps, not new validation limits.
    const content = section === 'profile' ? `Player context\n${'p'.repeat(24007)}` : `# SOUL\n${'🧪'.repeat(24007)}`;
    const writes = [];
    const mount = () => mountSettings({
      section,
      primary: { replace: nodes => root.replaceChildren(...nodes) },
      api: async (path, init = {}) => {
        if (path === '/bootstrap') return structuredClone(saved);
        if (path.endsWith('/reference-image')) return { ok: true, referenceImage: null };
        const value = JSON.parse(init.body);
        writes.push({ path, value });
        if (section === 'profile') { saved.operatorProfile = value; return { ok: true, operatorProfile: value }; }
        saved.roles[0] = { ...saved.roles[0], ...value };
        return { ok: true, role: saved.roles[0] };
      },
    });
    let cleanup = mount();
    try {
      await settle();
      const editor = () => descendants(root).find(node => node.attributes.get('name') === key);
      assert.equal(editor().attributes.has('maxlength'), false);
      assert.equal(descendants(root).find(node => node.attributes.get('name') === 'name').attributes.get('maxlength'), '120');
      if (section === 'roles') assert.equal(editor().attributes.has('required'), true);
      editor().value = content;
      descendants(root).find(node => node.tagName === 'FORM').onsubmit({ preventDefault() {} });
      await settle();
      assert.equal(writes.length, 1);
      assert.equal(writes[0].value[key], content);
      assert.equal(editor().value, content);
      cleanup();
      cleanup = mount();
      await settle();
      assert.equal(editor().value, content);
      assert.equal(editor().attributes.has('maxlength'), false);
    } finally { cleanup(); }
  });
}
test('control matches the Burrow chat shell with role rail, model toolbar, and a single Theater hero',async()=>{const root=new FakeNode('div');const calls=[];const cleanup=mountControl({root,api:async(path,init)=>{calls.push({path,init});return bootstrap;}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(root.textContent,/Roles/);assert.match(root.textContent,/Provider/);assert.match(root.textContent,/Model/);assert.match(root.textContent,/Effort/);assert.match(root.textContent,/Temp/);assert.match(root.textContent,/Group Chat/);assert.match(root.textContent,/New session/);assert.match(root.textContent,/A different role\. The same conversation\./);assert.equal(descendants(root).filter(x=>x.tagName==='IMG'&&x.attributes.get('alt')==='Theater').length,1);assert.doesNotMatch(root.textContent,/scene|branch|export|regenerate/i);const signal=calls[0].init.signal;cleanup();assert.equal(signal.aborted,true);assert.equal(root.children.length,0);});

test('settings uses primary and overflow surfaces for SOUL roles',async()=>{assert.deepEqual(settingsSections,[{id:'profile',label:'Operator profile'},{id:'roles',label:'Roles'}]);const primaryRoot=new FakeNode('div');const overflowRoot=new FakeNode('div');const calls=[];const cleanup=mountSettings({section:'roles',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});return bootstrap;}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(primaryRoot.textContent,/Edit House Goblin/);assert.match(primaryRoot.textContent,/SOUL/);assert.match(overflowRoot.textContent,/Saved roles/);assert.match(overflowRoot.textContent,/House Goblin/);assert.doesNotMatch(primaryRoot.textContent,/character card|scene setup/i);const signal=calls[0].init.signal;cleanup();assert.equal(signal.aborted,true);});


test('role Settings persists Forge permission and honestly gates unavailable Forge',async()=>{const primaryRoot=new FakeNode('div'),overflowRoot=new FakeNode('div'),calls=[];mountSettings({section:'roles',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});if(path==='/bootstrap')return bootstrap;return{role:{...bootstrap.roles[0],allowForgeImages:true}};}});await settle();let toggle=descendants(primaryRoot).find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-describedby')==='theater-role-forge-help');assert.equal(toggle.disabled,false);assert.equal(toggle.checked,false);toggle.checked=true;const form=descendants(primaryRoot).find(x=>x.tagName==='FORM');form.onsubmit({preventDefault(){}});await settle();assert.equal(calls[1].path,'/roles/house-goblin');assert.deepEqual(JSON.parse(calls[1].init.body),{name:'House Goblin',soul:'# SOUL\nA charismatic host.',allowForgeImages:true,avatar:'H'});toggle=descendants(primaryRoot).find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-describedby')==='theater-role-forge-help');assert.equal(toggle.checked,true);const unavailablePrimary=new FakeNode('div'),unavailableOverflow=new FakeNode('div');mountSettings({section:'roles',primary:{replace:nodes=>unavailablePrimary.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>unavailableOverflow.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async()=>({...bootstrap,forgeImages:{available:false,reason:'No image model selected.'}})});await settle();toggle=descendants(unavailablePrimary).find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-describedby')==='theater-role-forge-help');assert.equal(toggle.disabled,true);assert.match(unavailablePrimary.textContent,/No image model selected/);});

test('operator profile Settings is separate from roles and persists Theater-only context',async()=>{const primaryRoot=new FakeNode('div'),overflowRoot=new FakeNode('div'),calls=[];mountSettings({section:'profile',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});if(path==='/bootstrap')return bootstrap;return{ok:true,operatorProfile:{name:'Pixie',profile:'Magenta menace.'}};}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(primaryRoot.textContent,/Theater operator profile/);assert.match(primaryRoot.textContent,/separate from your normal Burrow identity/i);assert.equal(overflowRoot.children.length,0);const name=descendants(primaryRoot).find(x=>x.attributes.get('name')==='name'),profile=descendants(primaryRoot).find(x=>x.attributes.get('name')==='profile');assert.equal(name.value,'Rob');assert.match(profile.value,/goblin theater/);name.value='Pixie';profile.value='Magenta menace.';descendants(primaryRoot).find(x=>x.tagName==='FORM').onsubmit({preventDefault(){}});await settle();assert.equal(calls[1].path,'/operator-profile');assert.equal(calls[1].init.method,'PUT');assert.deepEqual(JSON.parse(calls[1].init.body),{name:'Pixie',profile:'Magenta menace.',avatar:''});assert.match(primaryRoot.textContent,/profile saved/);});

test('conversation actions rename, archive, restore, and delete while preserving a sensible selection',async()=>{const root=new FakeNode('div'),calls=[];let conversations=[{id:'first',title:'First scene',titleSource:'automatic',archivedAt:null,roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[]},{id:'second',title:'Old scene',titleSource:'manual',archivedAt:'2026-10-20T00:00:00Z',roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[]}];globalThis.prompt=()=> 'Renamed scene';const api=async(path,init={})=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations};if(init.method==='PUT'){const patch=JSON.parse(init.body),id=path.split('/').at(-1),current=conversations.find(x=>x.id===id);const conversation={...current,...('title'in patch?{title:patch.title,titleSource:'manual'}:{}),...('archived'in patch?{archivedAt:patch.archived?'2026-10-22T00:00:00Z':null}:{})};conversations=conversations.map(x=>x.id===id?conversation:x);return{conversation}}if(init.method==='DELETE'){conversations=conversations.filter(x=>x.id!==path.split('/').at(-1));return{ok:true}}};mountControl({root,api});await settle();let actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Rename').onclick();await settle();assert.equal(JSON.parse(calls.at(-1).init.body).title,'Renamed scene');assert.match(root.textContent,/Renamed scene/);actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Archive').onclick();await settle();assert.deepEqual(JSON.parse(calls.at(-1).init.body),{archived:true});assert.match(root.textContent,/Archived conversation/);assert.match(root.textContent,/Archived — Renamed scene/);actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Restore').onclick();await settle();assert.deepEqual(JSON.parse(calls.at(-1).init.body),{archived:false});actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Delete').onclick();descendants(root).find(x=>x.textContent==='Delete conversation'&&x.tagName==='BUTTON').onclick();await settle();assert.equal(calls.at(-1).init.method,'DELETE');assert.match(root.textContent,/Old scene/);assert.doesNotMatch(root.textContent,/Renamed scene/);});

test('deleting the final conversation makes an in-use role removable through Settings',async()=>{const root=new FakeNode('div'),calls=[];const conversation={id:'only',title:'Only scene',roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[]};mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations:[conversation]};return{ok:true};}});await settle();descendants(root).find(x=>x.tagName==='BUTTON'&&x.textContent==='Delete').onclick();descendants(root).find(x=>x.textContent==='Delete conversation'&&x.tagName==='BUTTON').onclick();await settle();assert.equal(calls.at(-1).path,'/conversations/only');assert.match(root.textContent,/A different role\. The same conversation\./);});

test('rejected new and existing role saves retain all submitted drafts for retry',async()=>{
 for(const existing of [false,true]){
 const root=new FakeNode('div');let attempts=0;
 const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},api:async path=>{if(path==='/bootstrap')return {...bootstrap,roles:existing?bootstrap.roles:[]};if(path.endsWith('/reference-image'))return{ok:true,roleId:'house-goblin',referenceImage:null};attempts++;throw new Error('temporary_failure')}});
 await settle();const field=name=>descendants(root).find(n=>n.attributes.get('name')===name);
 field('name').value='Draft name';field('soul').value='# Unsaved SOUL';field('allowForgeImages').checked=true;
 descendants(root).find(n=>n.tagName==='FORM').onsubmit({preventDefault(){}});await settle();
 assert.equal(field('name').value,'Draft name');assert.equal(field('soul').value,'# Unsaved SOUL');assert.equal(field('allowForgeImages').checked,true);assert.match(root.textContent,/temporary failure/);assert.equal(attempts,1);cleanup();
 }
});


test('Group Cancel is a callable close action and never creates a conversation',async()=>{
 const root=new FakeNode('div'),calls=[];const cleanup=mountControl({root,api:async path=>{calls.push(path);return {...bootstrap,roles:[...bootstrap.roles,{id:'second',name:'Second'}]}}});await settle();
 descendants(root).find(n=>n.tagName==='BUTTON'&&n.textContent==='Group Chat').onclick();
 const cancel=descendants(root).find(n=>n.tagName==='BUTTON'&&n.textContent==='Cancel');assert.equal(typeof cancel.onclick,'function');cancel.onclick();assert.equal(descendants(root).some(n=>n.attributes.get('role')==='dialog'),false);assert.deepEqual(calls,['/bootstrap']);cleanup();
});


test('role and profile avatar editors preview, remove, save and retain failed drafts', async()=>{
  for(const section of ['roles','profile']) {
    const root=new FakeNode('div'), calls=[];
    const avatar='data:image/png;base64,iVBORw0KGgo=';
    const data={...bootstrap,operatorProfile:{...bootstrap.operatorProfile,avatar},roles:bootstrap.roles.map(role=>({...role,avatar}))};
    mountSettings({section,primary:{replace:nodes=>root.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});if(path==='/bootstrap')return data;throw Error('save_failed');}});
    await settle();
    assert.ok(descendants(root).some(node=>node.tagName==='IMG'&&node.attributes.get('src')===avatar));
    descendants(root).find(node=>node.tagName==='BUTTON'&&node.textContent==='Remove').onclick();
    assert.equal(descendants(root).some(node=>node.tagName==='IMG'),false);
    const name=descendants(root).find(node=>node.attributes.get('name')==='name');name.value='Draft name';
    descendants(root).find(node=>node.tagName==='FORM').onsubmit({preventDefault(){}});await settle();
    assert.equal(JSON.parse(calls[1].init.body).avatar,'');
    assert.equal(descendants(root).find(node=>node.attributes.get('name')==='name').value,'Draft name');
    assert.match(root.textContent,/save failed/);
    assert.equal(descendants(root).some(node=>node.tagName==='IMG'),false);
  }
});


test('reference removal autosaves without replacing unsaved role or player fields and revokes previews',async()=>{
 for(const section of ['roles','profile']){
 const root=new FakeNode('div'),calls=[],revoked=[];const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
 URL.createObjectURL=()=> 'blob:reference';URL.revokeObjectURL=url=>revoked.push(url);
 try{
 const image={id:'portrait',contentUrl:'/api/reference/content',mimeType:'image/png'};
 const cleanup=mountSettings({section,primary:{replace:n=>root.replaceChildren(...n)},fetchContent:async()=>({ok:true,blob:async()=>new Blob(['photo'])}),api:async(path,init={})=>{if(path==='/bootstrap')return bootstrap;calls.push({path,init});return{ok:true,...(section==='roles'?{roleId:'house-goblin'}:{}),referenceImage:init.method==='DELETE'?null:image};}});
 await settle();await settle();const fields=descendants(root).filter(n=>n.tagName==='TEXTAREA'||n.attributes.get('name')==='name');fields[0].value='Unsaved name';fields[1].value='Unsaved fiction';
 const reference=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo');descendants(reference).find(n=>n.tagName==='BUTTON'&&n.textContent==='Remove').onclick();await settle();
 assert.equal(fields[0].value,'Unsaved name');assert.equal(fields[1].value,'Unsaved fiction');assert.ok(descendants(root).includes(fields[0]));assert.equal(calls.at(-1).init.method,'DELETE');assert.deepEqual(revoked,['blob:reference']);cleanup();assert.equal(calls[0].init.signal.aborted,true);
 }finally{URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
 }
});
test('new roles require save and reference failures retry only inside photo control',async()=>{
 const root=new FakeNode('div');let attempts=0;
 const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},api:async path=>{if(path==='/bootstrap')return bootstrap;attempts++;throw new Error('pending_image_work');}});await settle();
 const reference=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo');assert.match(reference.textContent,/pending image work/);descendants(reference).find(n=>n.textContent==='Retry'&&n.tagName==='BUTTON').onclick();await settle();assert.equal(attempts,2);
 descendants(root).find(n=>n.textContent==='New role'&&n.tagName==='BUTTON').onclick();assert.match(root.textContent,/Save this role before/);assert.equal(descendants(root).find(n=>n.textContent==='Upload'&&n.tagName==='BUTTON').disabled,true);cleanup();
});

test('reference paste uploads original bytes, rejects invalid files, and retries preview without replaying PUT',async()=>{
 const root=new FakeNode('div'),calls=[];let previews=0;const oldReader=globalThis.FileReader;
 globalThis.FileReader=class{readAsDataURL(file){this.result=file.content;this.onload();}};
 const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;URL.createObjectURL=()=> 'blob:uploaded';URL.revokeObjectURL=()=>{};
 try{
 const cleanup=mountSettings({section:'profile',primary:{replace:n=>root.replaceChildren(...n)},fetchContent:async()=>{if(++previews===1)throw new Error('preview_failed');return{ok:true,blob:async()=>new Blob(['original'])};},api:async(path,init={})=>{if(path==='/bootstrap')return bootstrap;calls.push({path,init});return{ok:true,referenceImage:init.method==='PUT'?{id:'new',contentUrl:'/api/photo',mimeType:'image/png'}:null};}});await settle();
 const reference=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo');
 const paste=file=>reference.onpaste({clipboardData:{files:[file]},preventDefault(){}});
 paste({type:'image/gif',size:1});paste({type:'image/png',size:20*1024*1024+1});assert.equal(calls.length,1);
 paste({name:'portrait.png',type:'image/png',size:12,content:'data:image/png;base64,b3JpZ2luYWw='});await settle();
 assert.deepEqual(JSON.parse(calls[1].init.body),{fileName:'portrait.png',content:'data:image/png;base64,b3JpZ2luYWw='});assert.match(reference.textContent,/preview failed/);
 descendants(reference).find(n=>n.tagName==='BUTTON'&&n.textContent==='Retry').onclick();await settle();assert.equal(previews,2);assert.equal(calls.length,2);cleanup();
 }finally{globalThis.FileReader=oldReader;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
});

for (const section of ['profile', 'roles']) {
  test(`${section} groups avatar and reference photo side by side without moving other fields`, async () => {
    const root = new FakeNode('div');
    const cleanup = mountSettings({section, primary:{replace:nodes=>root.replaceChildren(...nodes)}, api:async path=>path.endsWith('/reference-image')?{ok:true,...(section==='roles'?{roleId:'house-goblin'}:{}),referenceImage:null}:bootstrap});
    await settle();
    const form = descendants(root).find(node=>node.tagName==='FORM');
    const row = form.children[0];
    assert.equal(row.className, 'theater-portrait-row');
    assert.equal(row.children.length, 2);
    assert.equal(row.children[0].className, 'theater-avatar-editor');
    assert.equal(row.children[1].className, 'theater-avatar-editor theater-reference-editor');
    assert.equal(form.children[1].tagName, 'LABEL');
    assert.equal(descendants(form).filter(node=>node.tagName==='INPUT' && node.type==='file').length, 2);
    cleanup();
  });
}

// Browser lifecycle and timer fixture, scoped so older tests keep their real timers.

for (const section of ['roles', 'profile']) {
 test(`${section} image Paste offers focused HTTP fallback and accepts clipboard items`, async () => {
  const root=new FakeNode('div'), calls=[];
  const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator'), oldReader=globalThis.FileReader;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
  globalThis.FileReader=class { readAsDataURL(file){ this.result=file.content; this.onload(); } };
  try {
   const cleanup=mountSettings({section,primary:{replace:n=>root.replaceChildren(...n)},api:async(path,init={})=>{
    if(path==='/bootstrap')return bootstrap;
    calls.push({path,init});return{ok:true,...(section==='roles'?{roleId:'house-goblin'}:{}),referenceImage:null};
   }});
   await settle();
   const editors=descendants(root).filter(n=>['Avatar','Reference photo'].includes(n.attributes.get('aria-label')));
   assert.equal(editors.length,2);
   for(const editor of editors){
    const paste=descendants(editor).find(n=>n.tagName==='BUTTON'&&n.textContent==='Paste');
    assert.equal(paste.disabled,false);await paste.onclick();
    const target=descendants(editor).find(n=>n.attributes.get('aria-label')?.startsWith('Paste '));
    assert.equal(document.activeElement,target);assert.equal(target.hidden,false);
    editor.onpaste({target,clipboardData:{items:[]},preventDefault(){}});
    assert.match(editor.textContent,/No image found/);
   }
   const reference=editors[1],file={type:'image/png',size:8,name:'original.png',content:'data:image/png;base64,b3JpZw=='};
   let prevented=false;reference.onpaste({clipboardData:{items:[{type:file.type,getAsFile:()=>file}]},preventDefault(){prevented=true;}});
   await settle();assert.equal(prevented,true);
   assert.deepEqual(JSON.parse(calls.at(-1).init.body),{fileName:'original.png',content:file.content});
   cleanup();
  } finally {if(oldNavigator)Object.defineProperty(globalThis,'navigator',oldNavigator);else delete globalThis.navigator;globalThis.FileReader=oldReader;}
 });
}

test('clipboard permission denial falls back and late reads cannot cross teardown',async()=>{
 const root=new FakeNode('div'),old=Object.getOwnPropertyDescriptor(globalThis,'navigator');let resolve;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{read:async()=>{throw Error('denied')}}}});
 try{
 const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},api:async path=>path==='/bootstrap'?bootstrap:{ok:true,roleId:'house-goblin',referenceImage:null}});await settle();
 const editor=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo');
 const paste=descendants(editor).find(n=>n.tagName==='BUTTON'&&n.textContent==='Paste');
 await paste.onclick();assert.match(editor.textContent,/Clipboard access unavailable/);assert.match(document.activeElement.attributes.get('aria-label'),/Paste reference/);
 navigator.clipboard.read=()=>new Promise(r=>{resolve=r});const pending=paste.onclick();cleanup();
 resolve([{types:['image/png'],getType:()=>{throw Error('Must not read stale blob')}}]);await pending;
 assert.equal(root.children.length,0);
 }finally{if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;}
});

test('reference Paste reads Clipboard API original bytes and ignores a superseded getType result',async()=>{
 const root=new FakeNode('div'),old=Object.getOwnPropertyDescriptor(globalThis,'navigator'),oldReader=globalThis.FileReader,calls=[];
 let releaseBlob;
 const slowBlob=new Promise(r=>{releaseBlob=r});
 let reads=0;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{read:async()=>[{types:['text/plain','image/png'],getType:async type=>{assert.equal(type,'image/png');if(++reads===1)return slowBlob;return new Blob(['new-original'],{type});}}]}}});
 globalThis.FileReader=class {async readAsDataURL(file){this.result=`data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`;this.onload();}};
 try{
 const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},api:async(path,init={})=>{if(path==='/bootstrap')return bootstrap;calls.push({path,init});return{ok:true,roleId:'house-goblin',referenceImage:null}}});await settle();
 const editor=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo'),paste=descendants(editor).find(n=>n.tagName==='BUTTON'&&n.textContent==='Paste');
 const first=paste.onclick();await settle();await paste.onclick();await settle();
 releaseBlob(new Blob(['old-original'],{type:'image/png'}));await first;await settle();
 const puts=calls.filter(c=>c.init.method==='PUT');assert.equal(puts.length,1);
 assert.equal(JSON.parse(puts[0].init.body).content,'data:image/png;base64,bmV3LW9yaWdpbmFs');
 cleanup();
 }finally{if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;globalThis.FileReader=oldReader;}
});

const field=(root,label)=>descendants(root).find(n=>n.attributes.get('aria-label')===label);
const buttonNamed=(root,label)=>descendants(root).find(n=>n.tagName==='BUTTON'&&n.textContent===label);
const scene=(id='scene',extra={})=>({id,coreConversationId:`core-${id}`,title:id,roleId:'house-goblin',connectionId:'local',model:'stheno',...extra});
function sharedChat(){
 const mounts=[];
 return {version:1,mounts,mount(node,options){
  const surface={node,options,updates:[],unmounts:0};mounts.push(surface);
  // Core owns this subtree; Theater must retain it across its own renders.
  const content=new FakeNode('div','Core-owned surface');node.append(content);surface.content=content;
  return {update(next){surface.options=next;surface.updates.push(next)},unmount(){surface.unmounts++}};
 }};
}
function timersFixture(t){
 const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout,timers=new Set();
 globalThis.setTimeout=(fn,ms)=>{const timer={fn,ms};timers.add(timer);return timer};
 globalThis.clearTimeout=timer=>timers.delete(timer);
 t.after(()=>{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear});
 return {timers,async refresh(){const timer=[...timers].find(x=>x.ms===10000);assert.ok(timer,'bootstrap refresh scheduled');timers.delete(timer);timer.fn();await settle()}};
}

test('version 1 chat mounts Core identity and delegates participant and operator avatars without legacy speech',async()=>{
 const root=new FakeNode('div'),chat=sharedChat();
 const operator={name:'Player',avatar:'data:image/webp;base64,Yg=='};
 const role={...bootstrap.roles[0],avatar:'data:image/png;base64,YQ=='};
 const image={id:'image',type:'forge_image',coreTurnId:'turn',roleId:role.id,createdAt:'now',status:'completed',previewUrl:'/image.png'};
 const messages=[{id:'u',role:'user',content:'LEGACY OPERATOR'}, {id:'a',role:'assistant',content:'LEGACY SPEECH'}, {type:'text_generation',status:'pending'},image];
 const cleanup=mountControl({root,chat,api:async()=>({...bootstrap,operator,roles:[role],conversations:[scene('theater',{messages})]})});await settle();
 assert.equal(chat.mounts.length,1);const surface=chat.mounts[0];
 assert.equal(surface.options.conversationId,'core-theater');
 assert.deepEqual(surface.options.participants,[{id:role.id,name:role.name,avatar:role.avatar}]);
 assert.deepEqual(surface.options.operator,operator);assert.equal(surface.options.disabled,false);
 assert.equal(surface.options.placeholder,'Message House Goblin…');
 assert.deepEqual(surface.options.illustrations,[{id:'image',afterTurnId:'turn',speakerId:role.id,createdAt:'now',status:'completed',previewUrl:'/image.png',error:undefined}]);
 assert.equal('messages' in surface.options,false);assert.doesNotMatch(root.textContent,/LEGACY|Writing…/);
 assert.ok(descendants(root).some(n=>n.tagName==='IMG'&&n.attributes.get('src')===role.avatar));
 assert.equal(surface.node.children[0],surface.content);cleanup();assert.equal(surface.unmounts,1);

});

test('illustrations take precedence over legacy messages and forward only Forge cards',async()=>{
 const root=new FakeNode('div'),chat=sharedChat();
 mountControl({root,chat,api:async()=>({...bootstrap,conversations:[scene('group',{roleIds:['house-goblin','mara','missing'],archivedAt:'today',messages:[{type:'forge_image',id:'legacy'}],illustrations:[{type:'text',content:'DUPLICATE SPEECH'},{type:'forge_image',id:'pending',status:'pending'},{type:'forge_image',id:'failed',status:'failed',error:'paint failed'}]})],roles:[...bootstrap.roles,{id:'mara',name:'Mara'}]})});await settle();
 const options=chat.mounts[0].options;
 assert.equal(options.disabled,true);assert.equal(options.placeholder,'Message the group…');
 assert.deepEqual(options.participants,[{id:'house-goblin',name:'House Goblin',avatar:'H'},{id:'mara',name:'Mara',avatar:'M'}]);
 assert.deepEqual(options.illustrations.map(x=>[x.id,x.status,x.error]),[['pending','pending',undefined],['failed','failed','paint failed']]);
 assert.doesNotMatch(root.textContent,/DUPLICATE SPEECH/);assert.match(root.textContent,/Archived conversation/);
});

for(const chat of [undefined,{version:2,mount(){assert.fail('unsupported chat mounted')}}]){
 test(`unsupported shared chat version ${chat?.version??'absent'} presents an explicit compatibility alert`,async()=>{
  const root=new FakeNode('div');mountControl({root,chat,api:async()=>({...bootstrap,conversations:[scene()]})});await settle();
  assert.match(field(root,'Theater').textContent,/requires the shared Core chat UI/);
 });
}
test('unmigrated scenes explicitly retain history without mounting a private fallback',async()=>{
 const root=new FakeNode('div'),chat=sharedChat();mountControl({root,chat,api:async()=>({...bootstrap,conversations:[scene('old',{coreConversationId:null,messages:[{content:'PRIVATE HISTORY'}]})]})});await settle();
 assert.equal(chat.mounts.length,0);assert.match(root.textContent,/not been migrated/);assert.doesNotMatch(root.textContent,/PRIVATE HISTORY/);
});

test('send forwards exact message, attachments and idempotency key to encoded Theater turn and returns its response',async()=>{
 const root=new FakeNode('div'),chat=sharedChat(),calls=[];
 const response={ok:true,conversation:scene('local/id',{title:'Adopted title'}),turnId:'core-turn'};
 mountControl({root,chat,api:async(path,init)=>{calls.push({path,init});return path==='/bootstrap'?{...bootstrap,conversations:[scene('local/id')]}:response}});await settle();
 const attachments=[{name:'original.png',content:'data:image/png;base64,YQ==',type:'image/png',size:1}];
 const result=await chat.mounts[0].options.send({message:'  exact\n**message**  ',attachments,idempotencyKey:'core-key'});
 assert.equal(result,response);assert.equal(calls.length,2);assert.equal(calls[1].path,'/conversations/local%2Fid/turn');assert.equal(calls[1].init.method,'POST');
 assert.deepEqual(JSON.parse(calls[1].init.body),{content:'  exact\n**message**  ',attachments,idempotencyKey:'core-key'});
 assert.equal(calls[1].init.signal,calls[0].init.signal);assert.equal(calls[1].init.headers['content-type'],'application/json');
 field(root,'Open roles').onclick();
 assert.match(root.textContent,/Adopted title/);assert.equal(chat.mounts.length,1);assert.equal(chat.mounts[0].options.conversationId,'core-local/id');
});

test('send failures propagate to Core without Theater reconciliation requests',async()=>{
 const root=new FakeNode('div'),chat=sharedChat(),calls=[],failure=Error('provider_failed');
 mountControl({root,chat,api:async path=>{calls.push(path);if(path==='/bootstrap')return{...bootstrap,conversations:[scene()]};throw failure}});await settle();
 await assert.rejects(chat.mounts[0].options.send({message:'test',attachments:[],idempotencyKey:'retry-key'}),error=>error===failure);
 assert.deepEqual(calls,['/bootstrap','/conversations/scene/turn']);
});

test('role and session selection suspend inactive Core surfaces and preserve conversation identities',async()=>{
 const root=new FakeNode('div'),chat=sharedChat();
 mountControl({root,chat,api:async()=>({...bootstrap,roles:[...bootstrap.roles,{id:'second',name:'Second'}],conversations:[scene('a'),scene('b'),scene('c',{roleId:'second'})]})});await settle();
 const choose=id=>{const select=field(root,'Conversation');select.value=id;select.onchange()};
 const first=chat.mounts[0];choose('b');const second=chat.mounts[1];
 descendants(root).find(n=>n.className.split(' ').includes('theater-role')&&n.textContent.includes('Second')).onclick();
 assert.equal(chat.mounts.length,3);choose('c');
 descendants(root).find(n=>n.className.split(' ').includes('theater-role')&&n.textContent.includes('House Goblin')).onclick();choose('b');choose('a');
 assert.equal(chat.mounts.length,3);assert.equal(first.node.children[0],first.content);assert.equal(second.node.children[0],second.content);
 assert.equal(root.querySelector('.theater-core-chat'),first.node);assert.ok(first.updates.length);assert.ok(second.updates.length);
 assert.ok(first.updates.some(o=>o.active===false));assert.ok(second.updates.some(o=>o.active===false));
 assert.ok(first.updates.every(o=>o.conversationId==='core-a'));assert.ok(second.updates.every(o=>o.conversationId==='core-b'));
 assert.ok(chat.mounts.every(s=>s.unmounts===0));
});

test('bootstrap refresh updates the mounted surface and teardown aborts requests and stops polling',async t=>{
 const clock=timersFixture(t),root=new FakeNode('div'),chat=sharedChat(),calls=[];let resolveRefresh;
 mountControl({root,chat,api:async(path,init)=>{calls.push({path,init});if(calls.length===1)return{...bootstrap,conversations:[scene()]};return new Promise(resolve=>{resolveRefresh=resolve})}});await settle();
 const surface=chat.mounts[0];await clock.refresh();
 resolveRefresh({...bootstrap,operator:{name:'Updated',avatar:'U'},conversations:[scene('scene',{archivedAt:'today'})]});await settle();
 assert.equal(chat.mounts.length,1);assert.equal(surface.options.conversationId,'core-scene');assert.equal(surface.options.operator.name,'Updated');assert.equal(surface.options.disabled,true);assert.equal(surface.updates.length,1);
 await clock.refresh();const cleanup=controlCleanups.pop();cleanup();
 assert.ok(calls.every(c=>c.path==='/bootstrap'));assert.ok(calls.every(c=>c.init.signal===calls[0].init.signal&&c.init.signal.aborted));
 resolveRefresh({...bootstrap,conversations:[scene('late')]});await settle();
 assert.equal(clock.timers.size,0);assert.equal(surface.unmounts,1);assert.equal(surface.updates.length,1);assert.equal(chat.mounts.length,1);assert.equal(root.children.length,0);assert.equal(root.style.height,'');
});

test('initial bootstrap resolving after teardown cannot mount chat or schedule polling',async t=>{
 const clock=timersFixture(t),root=new FakeNode('div'),chat=sharedChat();let resolve;
 const cleanup=mountControl({root,chat,api:()=>new Promise(r=>{resolve=r})});cleanup();controlCleanups.pop();
 resolve({...bootstrap,conversations:[scene()]});await settle();assert.equal(chat.mounts.length,0);assert.equal(clock.timers.size,0);assert.equal(root.children.length,0);
});

test('generic model controls persist model, effort and temperature while retaining Core chat',async()=>{
 const root=new FakeNode('div'),chat=sharedChat(),patches=[];let conversation=scene();
 const models=[...bootstrap.models,{connectionId:'core',model:'reasoner',provider:'openai',reasoningEfforts:['low','high'],defaultReasoningEffort:'high',supportsTemperature:true,defaultTemperature:0.6}];
 mountControl({root,chat,api:async(path,init)=>{if(path==='/bootstrap')return{...bootstrap,models,conversations:[conversation]};const patch=JSON.parse(init.body);patches.push(patch);conversation={...conversation,...patch};return{conversation}}});await settle();
 const provider=field(root,'Provider');provider.value='core';provider.onchange();await settle();
 assert.deepEqual(patches[0],{connectionId:'core',model:'reasoner',effort:'high',temperature:0.6});
 assert.equal(field(root,'Effort').disabled,false);assert.equal(field(root,'Temperature').disabled,false);assert.equal(field(root,'Temperature').attributes.get('value'),'0.6');
 field(root,'Effort').value='low';field(root,'Effort').onchange();await settle();
 field(root,'Temperature').value='0.8';field(root,'Temperature').onchange();await settle();
 assert.deepEqual(patches.slice(1),[{effort:'low'},{temperature:0.8}]);assert.equal(chat.mounts.length,1);assert.equal(chat.mounts[0].options.conversationId,'core-scene');
});

test('new session and group creation mount server Core identities and deletion unmounts only the deleted surface',async()=>{
 const root=new FakeNode('div'),chat=sharedChat(),calls=[];
 mountControl({root,chat,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,roles:[...bootstrap.roles,{id:'second',name:'Second'}],conversations:[scene('original')]};if(init.method==='POST')return{conversation:scene(`created-${calls.length}`,{roleIds:JSON.parse(init.body).roleIds})};return{ok:true}}});await settle();
 await buttonNamed(root,'New session').onclick();await settle();assert.deepEqual(JSON.parse(calls[1].init.body),{roleIds:['house-goblin'],connectionId:'local',model:'stheno',effort:null,temperature:null});
 buttonNamed(root,'Group Chat').onclick();const participant=descendants(root).find(n=>n.tagName==='INPUT'&&n.attributes.get('value')==='second');participant.checked=true;participant.onchange();buttonNamed(root,'Create group').onclick();await settle();
 assert.deepEqual(JSON.parse(calls[2].init.body).roleIds,['house-goblin','second']);assert.equal(chat.mounts.length,3);assert.equal(chat.mounts[2].options.conversationId,'core-created-3');
 buttonNamed(root,'Delete').onclick();buttonNamed(root,'Cancel').onclick();assert.equal(calls.length,3);
 buttonNamed(root,'Delete').onclick();buttonNamed(root,'Delete conversation').onclick();await settle();
 assert.equal(calls[3].path,'/conversations/created-3');assert.equal(calls[3].init.method,'DELETE');assert.deepEqual(chat.mounts.map(s=>s.unmounts),[0,0,1]);assert.equal(root.querySelector('.theater-core-chat'),chat.mounts[1].node);
});

test('active panel identifies multiple previews and clears the notice on scene switch',async()=>{
 const root=new FakeNode('div'),chat=sharedChat();
 const image={id:'i',type:'forge_image',status:'completed',previewUrl:'/first.png'};
 const conversations=[scene('one',{messages:[image]}),scene('two',{messages:[image,{...image,id:'j',previewCount:2}]})];
 mountControl({root,chat,api:async()=>({...bootstrap,conversations})});await settle();
 const choose=id=>{const select=field(root,'Conversation');select.value=id;select.onchange()};
 assert.doesNotMatch(root.textContent,/Showing 1 of/);
 choose('two');assert.deepEqual(root.textContent.match(/Illustration 2: Showing 1 of 2 previews/g),['Illustration 2: Showing 1 of 2 previews']);
 choose('one');assert.doesNotMatch(root.textContent,/Showing 1 of/);
});
