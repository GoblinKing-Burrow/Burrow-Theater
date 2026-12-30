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
  test(`${section} editor saves and reloads complete names and prompt text beyond former caps`, async () => {
    const root = new FakeNode('div');
    let saved = structuredClone(bootstrap);
    const key = section === 'profile' ? 'profile' : 'soul';
    // Boundary probes for the removed caps, not new validation limits.
    const content = section === 'profile' ? `Player context\n${'p'.repeat(24007)}` : `# SOUL\n${'🧪'.repeat(24007)}`;
    const name = `The ${'🪶'.repeat(60)} Keeper of the Stacks`;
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
      const nameField = () => descendants(root).find(node => node.attributes.get('name') === 'name');
      assert.equal(nameField().attributes.has('maxlength'), false);
      nameField().value = name;
      if (section === 'roles') assert.equal(editor().attributes.has('required'), true);
      editor().value = content;
      descendants(root).find(node => node.tagName === 'FORM').onsubmit({ preventDefault() {} });
      await settle();
      assert.equal(writes.length, 1);
      assert.equal(writes[0].value[key], content);
      assert.equal(writes[0].value.name, name);
      assert.equal(editor().value, content);
      cleanup();
      cleanup = mount();
      await settle();
      assert.equal(editor().value, content);
      assert.equal(editor().attributes.has('maxlength'), false);
      assert.equal(nameField().value, name);
    } finally { cleanup(); }
  });
}
test('control matches the Burrow chat shell with role rail, model toolbar, and a single Theater hero',async()=>{const root=new FakeNode('div');const calls=[];const cleanup=mountControl({root,api:async(path,init)=>{calls.push({path,init});return bootstrap;}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(root.textContent,/Roles/);assert.match(root.textContent,/Provider/);assert.match(root.textContent,/Model/);assert.match(root.textContent,/Effort/);assert.match(root.textContent,/Temp/);assert.match(root.textContent,/Group Chat/);assert.match(root.textContent,/New session/);assert.match(root.textContent,/A different role\. The same conversation\./);assert.equal(descendants(root).filter(x=>x.tagName==='IMG'&&x.attributes.get('alt')==='Theater').length,1);assert.doesNotMatch(root.textContent,/scene|branch|export|regenerate/i);const signal=calls[0].init.signal;cleanup();assert.equal(signal.aborted,true);assert.equal(root.children.length,0);});

test('settings uses primary and overflow surfaces for SOUL roles',async()=>{assert.deepEqual(settingsSections,[{id:'profile',label:'Operator profile'},{id:'roles',label:'Roles',layout:'form-inventory'}]);const primaryRoot=new FakeNode('div');const overflowRoot=new FakeNode('div');const calls=[];const cleanup=mountSettings({section:'roles',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});return bootstrap;}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(primaryRoot.textContent,/Edit House Goblin/);assert.match(primaryRoot.textContent,/SOUL/);assert.match(overflowRoot.textContent,/Saved roles/);assert.match(overflowRoot.textContent,/House Goblin/);assert.match(overflowRoot.textContent,/New role/);assert.ok(descendants(overflowRoot).filter(n=>n.tagName==='BUTTON').every(n=>n.attributes.get('type')==='button'));assert.doesNotMatch(primaryRoot.textContent,/character card|scene setup/i);const signal=calls[0].init.signal;cleanup();assert.equal(signal.aborted,true);});

test('saved role selectors show only role names', async () => {
  const root = new FakeNode('div');
  const inventory = new FakeNode('div');
  const roles = [...bootstrap.roles, { id: 'second', name: 'Second', soul: '# SOUL\n\nSecond role instructions' }];
  const cleanup = mountSettings({
    section: 'roles',
    primary: { replace: nodes => root.replaceChildren(...nodes) },
    overflow: { replace: node => inventory.replaceChildren(node) },
    api: async path => path === '/bootstrap' ? { ...bootstrap, roles } : { ok: true, roleId: path.split('/')[2], referenceImage: null },
  });
  try {
    await settle();
    const selectors = () => descendants(inventory).filter(node => node.className === 'memory-connection-select');
    assert.deepEqual(selectors().map(node => node.textContent), roles.map(role => role.name));
    assert.ok(descendants(inventory).some(node => node.attributes.get('aria-label') === 'Delete Second'));
    selectors().at(-1).onclick();
    assert.equal(selectors().at(-1).attributes.get('aria-pressed'), 'true');
    assert.equal(root.querySelector('textarea').value, roles.at(-1).soul);
  } finally {
    cleanup();
  }
});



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


test('reference removal stages without replacing unsaved fields; discard restores saved preview and save revokes it',async()=>{
 for(const section of ['roles','profile']){
 const root=new FakeNode('div'),calls=[],revoked=[];const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
 URL.createObjectURL=()=> 'blob:reference';URL.revokeObjectURL=url=>revoked.push(url);
 try{
 const image={id:'portrait',contentUrl:'/api/reference/content',mimeType:'image/png'};
 const cleanup=mountSettings({section,primary:{replace:n=>root.replaceChildren(...n)},fetchContent:async()=>({ok:true,blob:async()=>new Blob(['photo'])}),api:async(path,init={})=>{if(path==='/bootstrap')return bootstrap;calls.push({path,init});return{ok:true,...(section==='roles'?{roleId:'house-goblin'}:{}),referenceImage:init.method==='DELETE'?null:image};}});
 await settle();await settle();const fields=descendants(root).filter(n=>n.tagName==='TEXTAREA'||n.attributes.get('name')==='name');fields[0].value='Unsaved name';fields[1].value='Unsaved fiction';
 const reference=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo');descendants(reference).find(n=>n.tagName==='BUTTON'&&n.textContent==='Remove').onclick();await settle();
 assert.equal(fields[0].value,'Unsaved name');assert.equal(fields[1].value,'Unsaved fiction');assert.ok(descendants(root).includes(fields[0]));assert.equal(calls.length,1);assert.deepEqual(revoked,[]);
 buttonNamed(root,'Discard').onclick();assert.ok(reference.querySelector('img'));assert.equal(calls.length,1);
 buttonNamed(reference,'Remove').onclick();root.querySelector('form').onsubmit({preventDefault(){}});await settle();
 assert.equal(calls.at(-1).init.method,'DELETE');assert.deepEqual(revoked,['blob:reference']);cleanup();assert.equal(calls[0].init.signal.aborted,true);
 }finally{URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
 }
});
test('new roles allow staging and reference load failures retry only inside photo control',async()=>{
 const root=new FakeNode('div');let attempts=0;
 const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},api:async path=>{if(path==='/bootstrap')return bootstrap;attempts++;throw new Error('pending_image_work');}});await settle();
 const reference=descendants(root).find(n=>n.attributes.get('aria-label')==='Reference photo');assert.match(reference.textContent,/pending image work/);descendants(reference).find(n=>n.textContent==='Retry'&&n.tagName==='BUTTON').onclick();await settle();assert.equal(attempts,2);
 descendants(root).find(n=>n.textContent==='New role'&&n.tagName==='BUTTON').onclick();assert.equal(buttonNamed(root,'Upload').disabled,false);cleanup();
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
 assert.equal(calls.length,1);root.querySelector('form').onsubmit({preventDefault(){}});await settle();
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
   assert.equal(calls.length,1);root.querySelector('form').onsubmit({preventDefault(){}});await settle();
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
 assert.equal(calls.length,1);root.querySelector('form').onsubmit({preventDefault(){}});await settle();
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
 const response={ok:true,conversation:scene('local/id',{title:'Adopted title'}),inputId:'core-input',turns:[{id:'core-turn',speakerId:'house-goblin'}]};
 mountControl({root,chat,api:async(path,init)=>{calls.push({path,init});return path==='/bootstrap'?{...bootstrap,conversations:[scene('local/id')]}:response}});await settle();
 const attachments=[{name:'original.png',content:'data:image/png;base64,YQ==',type:'image/png',size:1}];
 const result=await chat.mounts[0].options.send({message:'  exact\n**message**  ',attachments,idempotencyKey:'core-key'});
 assert.equal(result,response);assert.equal(result.inputId,'core-input');assert.equal(result.turns[0].id,'core-turn');assert.equal(calls.length,2);assert.equal(calls[1].path,'/conversations/local%2Fid/turn');assert.equal(calls[1].init.method,'POST');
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

for (const failSave of [false, true]) {
  test(`same-role reselection preserves live editors and drafts after ${failSave ? 'failed save' : 'editing'}`, async () => {
    const root = new FakeNode('div'), inventory = new FakeNode('div'), writes = [], reads = [];
    const roles = [...structuredClone(bootstrap.roles), { id: 'second', name: 'Second', soul: 'Second soul', avatar: 'S' }];
    const cleanup = mountSettings({ section: 'roles', primary: { replace: n => root.replaceChildren(...n) }, overflow: { replace: n => inventory.replaceChildren(...(Array.isArray(n) ? n : [n])) }, api: async (path, init = {}) => {
      if (path === '/bootstrap') return { ...bootstrap, roles };
      if (init.method === 'PUT') { writes.push(JSON.parse(init.body)); if (failSave) throw Error('save rejected'); return { role: { ...roles[0], ...JSON.parse(init.body) } }; }
      reads.push(path); return { ok: true, roleId: path.includes('second') ? 'second' : 'house-goblin', referenceImage: null };
    } });
    try {
      await settle();
      const field = name => descendants(root).find(n => n.attributes.get('name') === name);
      const choose = index => descendants(inventory).filter(n => n.className === 'memory-connection-select')[index];
      const draft = { name: 'Draft 🧪', soul: 'SOUL ' + '🧪'.repeat(24001), allowForgeImages: true, avatar: 'H' };
      field('name').value = draft.name; field('soul').value = draft.soul; field('allowForgeImages').checked = true;
      if (failSave) { root.querySelector('form').onsubmit({ preventDefault() {} }); await settle(); assert.equal(writes.length, 1); }
      const form = root.querySelector('form'), nodes = descendants(root), feedback = descendants(root).filter(n => n.className.split(' ').includes('theater-role-feedback')).at(-1);
      const avatarEditor = root.querySelector('.theater-avatar-editor');
      avatarEditor.querySelector('input').value = 'avatar-selection';
      const referenceEditor = root.querySelector('.theater-reference-editor');
      referenceEditor.querySelector('input').value = 'reference-selection';
      const feedbackText = feedback.textContent, readCount = reads.length, writeCount = writes.length;
      choose(0).onclick(); await settle();
      assert.equal(root.querySelector('form'), form);
      assert.deepEqual(descendants(root), nodes); // Avatar/reference controls remain mounted, including their local state.
      assert.equal(feedback.textContent, feedbackText);
      assert.equal(avatarEditor.querySelector('input').value, 'avatar-selection');
      assert.equal(referenceEditor.querySelector('input').value, 'reference-selection');
      assert.equal(field('name').value, draft.name); assert.equal(field('soul').value, draft.soul); assert.equal(field('allowForgeImages').checked, true);
      assert.equal(reads.length, readCount); assert.equal(writes.length, writeCount);
      if (failSave) assert.equal(feedback.attributes.get('role'), 'alert');
      else { form.onsubmit({ preventDefault() {} }); await settle(); assert.deepEqual(writes, [draft]); }
      globalThis.confirm = () => true; choose(1).onclick(); await settle(); assert.equal(field('name').value, 'Second'); assert.equal(field('soul').value, 'Second soul');
    } finally { cleanup(); }
  });
}

for (const kind of ['name', 'soul', 'forge', 'avatar', 'pending', 'failed-save', 'clean']) {
 test(`New role guards ${kind} against saved baseline and preserves cancel state`, async () => {
  const root=new FakeNode('div'), writes=[]; let prompts=0;
  const oldImage=globalThis.Image, oldCreate=URL.createObjectURL, oldRevoke=URL.revokeObjectURL;
  let pendingImage;
  globalThis.Image=class { constructor(){pendingImage=this;} set src(v){} };
  URL.createObjectURL=()=> 'blob:test'; URL.revokeObjectURL=()=>{};
  const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},api:async(path,init={})=>{
   if(path==='/bootstrap')return structuredClone(bootstrap);
   if(path.endsWith('/reference-image'))return{ok:true,roleId:'house-goblin',referenceImage:null};
   writes.push(JSON.parse(init.body)); if(kind==='failed-save'&&init.method==='PUT')throw Error('save rejected');
   return{role:{id:'new-role',...JSON.parse(init.body)}};
  }});
  try {
   await settle(); const field=n=>descendants(root).find(x=>x.attributes.get('name')===n);
   if(kind==='name'||kind==='failed-save')field('name').value='Draft 🧪';
   if(kind==='soul')field('soul').value='🧪'.repeat(24001);
   if(kind==='forge')field('allowForgeImages').checked=true;
   if(kind==='avatar')buttonNamed(root,'Remove').onclick();
   if(kind==='pending'){const input=root.querySelector('.theater-avatar-editor').querySelector('input');input.files=[{type:'image/png',size:12}];input.onchange();}
   if(kind==='failed-save'){root.querySelector('form').onsubmit({preventDefault(){}});await settle();}
   const nodes=descendants(root), form=root.querySelector('form'), before=writes.length;
   root.querySelector('.theater-reference-editor').querySelector('input').value='reference draft';
   const text=root.textContent;
   globalThis.confirm=message=>{prompts++;assert.match(message,/Discard unsaved role changes/);return false;};
   buttonNamed(root,'New role').onclick();
   if(kind!=='clean'){
    assert.equal(prompts,1);assert.equal(root.querySelector('form'),form);assert.deepEqual(descendants(root),nodes);assert.equal(root.textContent,text);
    assert.equal(root.querySelector('.theater-reference-editor').querySelector('input').value,'reference draft');
    globalThis.confirm=()=>{prompts++;return true;};buttonNamed(root,'New role').onclick();assert.equal(prompts,2);
   } else assert.equal(prompts,0);
   assert.equal(writes.length,before);assert.equal(field('name').value,'');assert.equal(field('soul').value,'');assert.equal(field('allowForgeImages').checked,false);
   if(kind==='pending'){pendingImage.onerror();await settle();assert.doesNotMatch(root.textContent,/Could not read|Processing image/);}
   globalThis.confirm=()=>{throw Error('clean blank must not prompt');};buttonNamed(root,'New role').onclick();
   field('name').value='New 🧪';field('soul').value='New soul';root.querySelector('form').onsubmit({preventDefault(){}});await settle();
   assert.deepEqual(writes.at(-1),{name:'New 🧪',soul:'New soul',allowForgeImages:false,avatar:''});
  } finally {cleanup();globalThis.Image=oldImage;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
 });
}

for (const kind of ['name', 'soul', 'forge', 'avatar', 'pending', 'failed-save', 'clean', 'blank-new']) {
 test(`Different role guards ${kind} against saved baseline and preserves cancel state`, async () => {
  const root=new FakeNode('div'), inventory=new FakeNode('div'), writes=[]; let prompts=0;
  const oldImage=globalThis.Image, oldCreate=URL.createObjectURL, oldRevoke=URL.revokeObjectURL;
  let pendingImage;
  globalThis.Image=class { constructor(){pendingImage=this;} set src(v){} };
  URL.createObjectURL=()=> 'blob:test'; URL.revokeObjectURL=()=>{};
  const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},overflow:{replace:n=>inventory.replaceChildren(...(Array.isArray(n)?n:[n]))},api:async(path,init={})=>{
   if(path==='/bootstrap')return {...structuredClone(bootstrap),roles:[...structuredClone(bootstrap.roles),{id:'second',name:'Second',soul:'Second soul',avatar:'S'}]};
   if(path.endsWith('/reference-image'))return{ok:true,roleId:'house-goblin',referenceImage:null};
   writes.push(JSON.parse(init.body)); if(kind==='failed-save'&&init.method==='PUT')throw Error('save rejected');
   return{role:{id:'new-role',...JSON.parse(init.body)}};
  }});
  try {
   await settle(); const field=n=>descendants(root).find(x=>x.attributes.get('name')===n);
   if(kind==='blank-new'){buttonNamed(inventory,'New role').onclick();field('soul').value='Blank draft 🧪';}
   if(kind==='name'||kind==='failed-save')field('name').value='Draft 🧪';
   if(kind==='soul')field('soul').value='🧪'.repeat(24001);
   if(kind==='forge')field('allowForgeImages').checked=true;
   if(kind==='avatar')buttonNamed(root,'Remove').onclick();
   if(kind==='pending'){const input=root.querySelector('.theater-avatar-editor').querySelector('input');input.files=[{type:'image/png',size:12}];input.onchange();}
   if(kind==='failed-save'){root.querySelector('form').onsubmit({preventDefault(){}});await settle();}
   const nodes=descendants(root), form=root.querySelector('form'), before=writes.length;
   root.querySelector('.theater-reference-editor').querySelector('input').value='reference draft';
   const text=root.textContent;
   globalThis.confirm=message=>{prompts++;assert.match(message,/Discard unsaved role changes/);return false;};
   descendants(inventory).filter(n=>n.className==='memory-connection-select')[1].onclick();
   if(kind!=='clean'){
    assert.equal(prompts,1);assert.equal(root.querySelector('form'),form);assert.deepEqual(descendants(root),nodes);assert.equal(root.textContent,text);
    assert.equal(root.querySelector('.theater-reference-editor').querySelector('input').value,'reference draft');
    globalThis.confirm=()=>{prompts++;return true;};descendants(inventory).filter(n=>n.className==='memory-connection-select')[1].onclick();assert.equal(prompts,2);
   } else assert.equal(prompts,0);
   assert.equal(writes.length,before);assert.equal(field('name').value,'Second');assert.equal(field('soul').value,'Second soul');assert.equal(field('allowForgeImages').checked,false);
   if(kind==='pending'){pendingImage.onerror();await settle();assert.doesNotMatch(root.textContent,/Could not read|Processing image/);}
   globalThis.confirm=()=>{throw Error('clean selection must not prompt');};descendants(inventory).filter(n=>n.className==='memory-connection-select')[0].onclick();
   field('name').value='New 🧪';field('soul').value='New soul';root.querySelector('form').onsubmit({preventDefault(){}});await settle();
   assert.deepEqual(writes.at(-1),{name:'New 🧪',soul:'New soul',allowForgeImages:false,avatar:'H'});
  } finally {cleanup();globalThis.Image=oldImage;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
 });
}

for (const kind of ['cancel', 'failure', 'failed-save', 'other-role', 'success', 'pending']) {
 test(`Role deletion preserves drafts: ${kind}`, async () => {
  const root=new FakeNode('div'), inventory=new FakeNode('div'), writes=[];
  const oldImage=globalThis.Image, oldCreate=URL.createObjectURL, oldRevoke=URL.revokeObjectURL;
  let pendingImage;
  globalThis.Image=class { constructor(){pendingImage=this;} set src(v){} };
  URL.createObjectURL=()=> 'blob:test'; URL.revokeObjectURL=()=>{};
  const cleanup=mountSettings({section:'roles',primary:{replace:n=>root.replaceChildren(...n)},overflow:{replace:n=>inventory.replaceChildren(...(Array.isArray(n)?n:[n]))},api:async(path,init={})=>{
   if(path==='/bootstrap')return {...structuredClone(bootstrap),roles:[...structuredClone(bootstrap.roles),{id:'second',name:'Second',soul:'Second soul',avatar:'S'}]};
   if(path.endsWith('/reference-image'))return{ok:true,roleId:'house-goblin',referenceImage:null};
   writes.push({path,method:init.method});
   if(init.method==='PUT'||['failure','failed-save'].includes(kind))throw Error('role_in_use');
   return{ok:true};
  }});
  try {
   await settle();const field=n=>descendants(root).find(x=>x.attributes.get('name')===n);
   field('name').value='Draft 🧪';field('soul').value='🧪'.repeat(24001);field('allowForgeImages').checked=true;
   buttonNamed(root,'Remove').onclick();
   if(kind==='failed-save'){root.querySelector('form').onsubmit({preventDefault(){}});await settle();}
   if(kind==='pending'){const input=root.querySelector('.theater-avatar-editor').querySelector('input');input.files=[{type:'image/png',size:12}];input.onchange();}
   const form=root.querySelector('form'), reference=root.querySelector('.theater-reference-editor');reference.querySelector('input').value='reference draft';
   const before=root.textContent, count=writes.length;let prompts=0;
   globalThis.confirm=()=>{prompts++;return kind!=='cancel';};
   const remove=()=>descendants(inventory).filter(n=>n.tagName==='BUTTON'&&n.attributes.get('aria-label')?.startsWith('Delete '))[kind==='other-role'?1:0].onclick();
   await remove();await settle();assert.equal(prompts,1);
   if(kind==='cancel'||kind==='pending'){
    assert.equal(writes.length,count);assert.equal(root.querySelector('form'),form);assert.equal(root.querySelector('.theater-reference-editor'),reference);assert.equal(reference.querySelector('input').value,'reference draft');
    if(kind==='cancel')assert.equal(root.textContent,before);
    else {assert.match(root.textContent,/Wait for the avatar image/);pendingImage.onerror();await settle();await remove();await settle();assert.equal(writes.length,count+1);assert.equal(field('name').value,'');}
   }else{
    assert.equal(writes.length,count+1);assert.equal(writes.at(-1).method,'DELETE');
    if(kind==='success'){assert.equal(field('name').value,'');assert.equal(field('soul').value,'');}
    else {assert.equal(field('name').value,'Draft 🧪');assert.equal(field('soul').value,'🧪'.repeat(24001));assert.equal(field('allowForgeImages').checked,true);assert.equal(root.querySelector('.theater-avatar-preview').textContent.includes('H'),false);if(kind!=='other-role')assert.match(root.textContent,/still has conversations/);}
   }
  }finally{cleanup();globalThis.Image=oldImage;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
 });
}

// Exercise the optional imperative host contract through the actual mounted UI.
async function rolesHost(write = async (path, init) => ({ role: { ...bootstrap.roles[0], ...JSON.parse(init.body) } })) {
  const root = new FakeNode('div'), calls = [], registrations = [];
  let draft = null, navigations = 0;
  const cleanup = mountSettings({ section: 'roles', primary: { replace: nodes => root.replaceChildren(...nodes) },
    setDraft: value => { draft = value; registrations.push(value); },
    api: async (path, init = {}) => {
      if (path === '/bootstrap') return structuredClone(bootstrap);
      if (path.endsWith('/reference-image')) return { ok: true, roleId: 'house-goblin', referenceImage: null };
      calls.push({ path, init }); return write(path, init);
    } });
  const field = name => descendants(root).find(node => node.attributes.get('name') === name);
  const edit = (name, value) => { const node = field(name); if (name === 'allowForgeImages') { node.checked = value; node.onchange(); } else { node.value = value; node.oninput(); } };
  async function navigate(choice) {
    if (draft?.busy) return false;
    if (draft?.dirty) {
      if (choice === 'Stay') return false;
      if (choice === 'Save' && (!(await draft.save()) || draft?.dirty || draft?.busy)) return false;
      if (choice === 'Discard') draft.discard();
    }
    navigations++; return true;
  }
  assert.equal(draft.busy, true);
  await settle();
  return { root, field, edit, navigate, cleanup, calls, registrations, get draft() { return draft; }, get navigations() { return navigations; } };
}

test('mounted roles host publishes live changes, Stay, clean navigation, discard baseline and cleanup', async () => {
  const host = await rolesHost();
  try {
    assert.equal(host.draft.dirty, false); assert.equal(host.draft.busy, false);
    assert.equal(await host.navigate(), true);
    for (const [key, value] of [['name', 'Unsaved'], ['soul', 'New SOUL'], ['allowForgeImages', true]]) {
      host.edit(key, value); assert.equal(host.draft.dirty, true);
      assert.equal(await host.navigate('Stay'), false); assert.equal(host.calls.length, 0);
      assert.equal(await host.navigate('Discard'), true); assert.equal(host.draft.dirty, false);
    }
    host.root.querySelector('.theater-avatar-editor').querySelectorAll('button').find(n => n.textContent === 'Remove').onclick();
    assert.equal(host.draft.dirty, true); host.draft.discard();
    assert.equal(host.root.querySelector('.theater-avatar-preview').textContent, 'H');
    const retired = host.draft; host.cleanup(); assert.equal(host.draft, null);
    assert.equal(await retired.save(), false); retired.discard(); assert.equal(host.draft, null);
  } finally { host.cleanup(); }
});

for (const outcome of ['failure', 'malformed', 'success', 'newer', 'late-cleanup']) {
  test(`mounted roles host Save contract: ${outcome}`, async () => {
    let resolve, reject;
    const host = await rolesHost(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
    try {
      host.edit('name', '   '); assert.equal(await host.navigate('Save'), false); assert.equal(host.calls.length, 0);
      host.edit('name', 'Saved name');
      const navigation = host.navigate('Save');
      assert.equal(host.draft.busy, true); assert.equal(await host.navigate('Discard'), false);
      if (outcome === 'newer') host.edit('soul', 'Edited during request');
      if (outcome === 'late-cleanup') host.cleanup();
      if (outcome === 'failure') reject(new Error('save_failed'));
      else resolve(outcome === 'malformed' ? { role: {} } : { role: { ...bootstrap.roles[0], name: 'Saved name' } });
      assert.equal(await navigation, outcome === 'success');
      if (outcome === 'late-cleanup') { assert.equal(host.draft, null); return; }
      assert.equal(host.draft.busy, false);
      assert.equal(host.draft.dirty, outcome !== 'success');
      if (outcome === 'newer') {
        assert.equal(host.field('soul').value, 'Edited during request'); host.draft.discard();
        assert.equal(host.field('name').value, 'Saved name'); assert.equal(host.field('soul').value, bootstrap.roles[0].soul);
      }
    } finally { host.cleanup(); }
  });
}

test('mounted roles host blocks pending avatar work synchronously and ignores disposed completion', async () => {
  const originalImage = globalThis.Image, originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  let image;
  globalThis.Image = class { constructor() { image = this; } set src(value) {} };
  URL.createObjectURL = () => 'blob:pending'; URL.revokeObjectURL = () => {};
  const host = await rolesHost();
  try {
    const input = host.root.querySelector('.theater-avatar-editor').querySelector('input');
    input.files = [{ type: 'image/png', size: 10 }]; input.onchange();
    assert.equal(host.draft.dirty, true); assert.equal(host.draft.busy, true);
    assert.equal(await host.draft.save(), false); assert.equal(await host.navigate('Save'), false);
    assert.equal(host.calls.length, 0);
    host.draft.discard(); assert.equal(host.draft.dirty, false); assert.equal(host.draft.busy, false);
    image.onerror(); await settle(); assert.equal(host.draft.dirty, false);
    host.cleanup(); assert.equal(host.registrations.at(-1), null);
  } finally { host.cleanup(); globalThis.Image = originalImage; URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; }
});

// Synthetic host navigation exercises the mounted profile contract, not a browser modal.
async function profileHost(write = async (path, init) => ({ operatorProfile: { ...bootstrap.operatorProfile, ...JSON.parse(init.body) } })) {
  const root = new FakeNode('div'), calls = [], registrations = [];
  let draft = null, navigations = 0;
  const cleanup = mountSettings({ section: 'profile', primary: { replace: nodes => root.replaceChildren(...nodes) },
    setDraft: value => { draft = value; registrations.push(value); },
    api: async (path, init = {}) => {
      if (path === '/bootstrap') return { ...structuredClone(bootstrap), operatorProfile: { ...bootstrap.operatorProfile, avatar: 'R' } };
      if (path.endsWith('/reference-image')) return { ok: true, referenceImage: null };
      calls.push({ path, init }); return write(path, init);
    } });
  const field = name => descendants(root).find(node => node.attributes.get('name') === name);
  const edit = (name, value) => { const node = field(name); node.value = value; node.oninput(); };
  async function navigate(choice) {
    if (draft?.busy) return false;
    if (draft?.dirty) {
      if (choice === 'Stay') return false;
      if (choice === 'Save' && (!(await draft.save()) || draft?.dirty || draft?.busy)) return false;
      if (choice === 'Discard') draft.discard();
    }
    navigations++; return true;
  }
  assert.equal(draft.busy, true);
  await settle();
  return { root, field, edit, navigate, cleanup, calls, registrations, get draft() { return draft; }, get navigations() { return navigations; } };
}

test('mounted profile synthetic host publishes live changes, Stay, clean navigation, discard baseline and cleanup', async () => {
  const host = await profileHost();
  try {
    assert.equal(host.draft.dirty, false); assert.equal(host.draft.busy, false);
    assert.equal(await host.navigate(), true);
    for (const [key, value] of [['name', 'Unsaved'], ['profile', 'New context']]) {
      host.edit(key, value); assert.equal(host.draft.dirty, true);
      assert.equal(await host.navigate('Stay'), false); assert.equal(host.calls.length, 0);
      assert.equal(await host.navigate('Discard'), true); assert.equal(host.draft.dirty, false);
    }
    host.root.querySelector('.theater-avatar-editor').querySelectorAll('button').find(n => n.textContent === 'Remove').onclick();
    assert.equal(host.draft.dirty, true); host.draft.discard();
    assert.equal(host.root.querySelector('.theater-avatar-preview').textContent, 'R');
    const retired = host.draft; host.cleanup(); assert.equal(host.draft, null);
    assert.equal(await retired.save(), false); retired.discard(); assert.equal(host.draft, null);
  } finally { host.cleanup(); }
});

for (const outcome of ['failure', 'malformed', 'success', 'newer', 'newer-failure', 'late-cleanup']) {
  test(`mounted profile synthetic host Save contract: ${outcome}`, async () => {
    let resolve, reject;
    const host = await profileHost(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
    try {
      host.edit('name', '   '); assert.equal(await host.navigate('Save'), false); assert.equal(host.calls.length, 0);
      host.edit('name', 'Saved name');
      const navigation = host.navigate('Save');
      assert.equal(host.draft.busy, true); assert.equal(await host.navigate('Discard'), false);
      if (outcome.startsWith('newer')) host.edit('profile', 'Edited during request');
      if (outcome === 'late-cleanup') host.cleanup();
      if (outcome === 'failure' || outcome === 'newer-failure') reject(new Error('save_failed'));
      else resolve(outcome === 'malformed' ? { operatorProfile: {} } : { operatorProfile: { ...bootstrap.operatorProfile, name: 'Saved name' } });
      assert.equal(await navigation, outcome === 'success');
      if (outcome === 'late-cleanup') { assert.equal(host.draft, null); return; }
      assert.equal(host.draft.busy, false);
      assert.equal(host.draft.dirty, outcome !== 'success');
      if (outcome.startsWith('newer')) {
        assert.equal(host.field('profile').value, 'Edited during request'); host.draft.discard();
        assert.equal(host.field('name').value, outcome === 'newer' ? 'Saved name' : bootstrap.operatorProfile.name); assert.equal(host.field('profile').value, bootstrap.operatorProfile.profile);
      }
    } finally { host.cleanup(); }
  });
}

test('mounted profile synthetic host blocks pending avatar work synchronously and ignores disposed completion', async () => {
  const originalImage = globalThis.Image, originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  let image;
  globalThis.Image = class { constructor() { image = this; } set src(value) {} };
  URL.createObjectURL = () => 'blob:pending'; URL.revokeObjectURL = () => {};
  const host = await profileHost();
  try {
    const input = host.root.querySelector('.theater-avatar-editor').querySelector('input');
    input.files = [{ type: 'image/png', size: 10 }]; input.onchange();
    assert.equal(host.draft.dirty, true); assert.equal(host.draft.busy, true);
    assert.equal(await host.draft.save(), false); assert.equal(await host.navigate('Save'), false);
    assert.equal(host.calls.length, 0);
    host.draft.discard(); assert.equal(host.draft.dirty, false); assert.equal(host.draft.busy, false);
    image.onerror(); await settle(); assert.equal(host.draft.dirty, false);
    host.cleanup(); assert.equal(host.registrations.at(-1), null);
  } finally { host.cleanup(); globalThis.Image = originalImage; URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; }
});

test('recovered dialogue is read only, lazy and separate from shared chat',async t=>{
 const root=new FakeNode('div'),chat=sharedChat(),clock=timersFixture(t),reads=[];
 const content='<b>literal</b> 🐲\n  ';
 mountControl({root,chat,api:async path=>{
  if(path==='/bootstrap')return {...bootstrap,conversations:[scene('legacy',{hasRecoveredDialogue:true})]};
  reads.push(path);return {replies:[{speaker:'Mara',content}]};
 }});await settle();
 const panel=root.querySelector('.theater-recovered');assert.ok(panel);assert.deepEqual(reads,[]);
 panel.open=true;await panel.ontoggle();await clock.refresh();
 assert.equal(root.querySelector('.theater-recovered'),panel);
 assert.ok(panel.textContent.endsWith('Mara'+content));
 assert.deepEqual(reads,['/conversations/legacy/recovered-dialogue']);
 assert.doesNotMatch(JSON.stringify(chat.mounts[0].options),/literal/);
});

for (const section of ['roles', 'profile']) {
  for (const sharedActions of [false, true]) test(`${section} (sharedActions=${sharedActions}): form actions and shared navigation stage, discard and retry the same reference draft`, async () => {
    const root = new FakeNode('div'), writes = [];
    const previousReader = globalThis.FileReader;
    let draft, reader, finish;
    globalThis.FileReader = class { readAsDataURL(file) { reader = this; this.result = file.content; } };
    const role = section === 'roles';
    const image = { id: 'new', contentUrl: '/api/photo', mimeType: 'image/png' };
    const receipt = referenceImage => ({ ok: true, ...(role ? { roleId: 'created' } : {}), referenceImage });
    const cleanup = mountSettings({ sharedActions, section, primary: { replace: nodes => root.replaceChildren(...nodes) },
      setDraft: value => { draft = value; },
      api: async (path, init) => {
        if (path === '/bootstrap') return { ...bootstrap, roles: [] };
        if (init.method === 'GET') return receipt(null);
        writes.push([init.method, path]);
        if (path.endsWith('/reference-image')) return new Promise(resolve => { finish = resolve; });
        const fields = JSON.parse(init.body);
        return role ? { role: { ...fields, id: 'created' } } : { operatorProfile: fields };
      } });
    try {
      await settle();
      const action = label => buttonNamed(root, label);
      const checkActions = disabled => {
        for (const label of ['Save changes', 'Discard']) {
          if (sharedActions) assert.ok(!action(label));
          else assert.equal(action(label).disabled, disabled);
        }
      };
      const stage = () => {
        const input = field(root, 'Choose reference photo');
        input.files = [{ type: 'image/png', name: 'new.png', size: 1, content: 'data:image/png;base64,YQ==' }];
        input.onchange();
      };
      const edit = (name, value) => {
        const input = descendants(root).find(node => node.attributes.get('name') === name);
        input.value = value; input.oninput();
      };
      checkActions(true);
      stage(); assert.equal(draft.busy, true); assert.equal(draft.dirty, true);
      assert.equal(await draft.save(), false); draft.discard(); reader.onload();
      assert.equal(draft.dirty, false); assert.equal(draft.busy, false);
      stage(); reader.onload(); assert.equal(draft.dirty, true); checkActions(false);
      if (sharedActions) draft.discard(); else action('Discard').onclick(); assert.equal(draft.dirty, false);
      edit('name', 'Tess'); if (role) edit('soul', 'A storyteller.');
      stage(); reader.onload(); assert.deepEqual(writes, []);
      checkActions(false);
      const saving = draft.save(); await settle();
      assert.equal(draft.busy, true); checkActions(true);
      assert.equal(await draft.save(), false); draft.discard();
      finish(receipt(null)); assert.equal(await saving, false);
      assert.equal(draft.dirty, true); assert.equal(draft.busy, false);
      assert.match(root.textContent, /fields saved. Reference photo not saved/);
      assert.ok(root.querySelector('.theater-reference-editor').querySelector('img'));
      const retry = draft.save(); await settle(); finish(receipt(image)); assert.equal(await retry, true);
      const photo = ['PUT', role ? '/roles/created/reference-image' : '/operator-profile/reference-image'];
      assert.deepEqual(writes, [role ? ['POST', '/roles'] : ['PUT', '/operator-profile'], photo, photo]);
      assert.equal(draft.dirty, false); checkActions(true);
    } finally { cleanup(); globalThis.FileReader = previousReader; }
  });
}
