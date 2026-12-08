import test from 'node:test';
import assert from 'node:assert/strict';
import { mountControl } from '../ui/control.js';
import { mountSettings, settingsSections } from '../ui/settings.js';

class FakeNode {
  constructor(tag='#text',text='',namespaceURI='http://www.w3.org/1999/xhtml'){this.tagName=tag.toUpperCase();this.namespaceURI=namespaceURI;this.children=[];this.attributes=new Map();this.listeners=new Map();this.parentNode=null;this._text=text;this.value='';this.disabled=false;this.hidden=false;this.className='';this.checked=false;}
  append(...nodes){for(const value of nodes){if(value==='')continue;const child=typeof value==='string'?new FakeNode('#text',value):value;child.parentNode=this;this.children.push(child);}}
  replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes);}
  setAttribute(k,v){this.attributes.set(k,String(v));if(k==='type')this.type=String(v);if(k==='id')this.id=String(v);}
  addEventListener(k,v){this.listeners.set(k,v);}
  removeEventListener(k,v){if(this.listeners.get(k)===v)this.listeners.delete(k);}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this);}
  querySelector(selector){const all=descendants(this).slice(1);if(selector.startsWith('.'))return all.find(x=>x.className.split(' ').includes(selector.slice(1)))||null;return all.find(x=>x.tagName===selector.toUpperCase())||null;}
  setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}
  scrollTo(){} click(){} focus(){document.activeElement=this;} reportValidity(){return true;}
  set textContent(v){this._text=String(v);this.children=[];} get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
}
const descendants=node=>[node,...node.children.flatMap(descendants)];
const documentFixture={createElement:tag=>new FakeNode(tag),createElementNS:(namespaceURI,tag)=>new FakeNode(tag,'',namespaceURI),createTextNode:text=>new FakeNode('#text',text)};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test.beforeEach(()=>{globalThis.document=documentFixture;globalThis.requestAnimationFrame=(fn)=>fn();globalThis.confirm=()=>true;globalThis.prompt=()=>null;});
test.afterEach(()=>{delete globalThis.document;delete globalThis.requestAnimationFrame;delete globalThis.confirm;delete globalThis.prompt;});

const bootstrap={ok:true,operatorProfile:{name:'Rob',profile:'# Player\nLikes goblin theater.'},forgeImages:{available:true},operator:{name:'Rob',avatar:'R'},models:[{connectionId:'local',model:'stheno',provider:'ollama'}],roles:[{id:'house-goblin',name:'House Goblin',soul:'# SOUL\nA charismatic host.',avatar:'H',allowForgeImages:false}],conversations:[]};
test('control matches the Burrow chat shell with role rail, model toolbar, and a single Theater hero',async()=>{const root=new FakeNode('div');const calls=[];const cleanup=mountControl({root,api:async(path,init)=>{calls.push({path,init});return bootstrap;}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(root.textContent,/Roles/);assert.match(root.textContent,/Provider/);assert.match(root.textContent,/Model/);assert.match(root.textContent,/Effort/);assert.match(root.textContent,/Temp/);assert.match(root.textContent,/Group Chat/);assert.match(root.textContent,/New session/);assert.match(root.textContent,/A different role\. The same conversation\./);assert.equal(descendants(root).filter(x=>x.tagName==='IMG'&&x.attributes.get('alt')==='Theater').length,1);assert.doesNotMatch(root.textContent,/scene|branch|export|regenerate/i);const signal=calls[0].init.signal;cleanup();assert.equal(signal.aborted,true);assert.equal(root.children.length,0);});
test('control renders a familiar transcript and functional composer actions without operational machinery',async()=>{const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'u',role:'user',content:'Hello.',createdAt:'2026-10-21T12:00:00Z'},{id:'a',role:'assistant',content:'Welcome in.',createdAt:'2026-10-21T12:00:01Z'}]}]})});await settle();assert.match(root.textContent,/Rob/);assert.match(root.textContent,/House Goblin/);assert.match(root.textContent,/Hello\./);assert.match(root.textContent,/Welcome in\./);const nodes=descendants(root),composer=nodes.find(x=>x.tagName==='TEXTAREA'&&x.attributes.get('aria-label')==='Message'),emoji=nodes.find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Insert emoji'),send=nodes.find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Send message');assert.ok(composer);assert.ok(emoji);const sendIcon=send?.children.find(x=>x.tagName==='SVG'),emojiIcon=emoji?.children.find(x=>x.tagName==='SVG');assert.equal(sendIcon?.namespaceURI,'http://www.w3.org/2000/svg');assert.equal(sendIcon?.children.every(x=>x.namespaceURI==='http://www.w3.org/2000/svg'),true);assert.equal(emojiIcon?.namespaceURI,'http://www.w3.org/2000/svg');assert.equal(emojiIcon?.children.every(x=>x.namespaceURI==='http://www.w3.org/2000/svg'),true);assert.doesNotMatch(root.textContent,/Enter to send|Shift\+Enter|when you are ready/i);assert.equal(nodes.some(x=>x.className==='theater-hint'),false);emoji.onclick();const heart=descendants(root).find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Insert 💖');assert.ok(heart);const openComposer=descendants(root).find(x=>x.tagName==='TEXTAREA');openComposer.value='Hello ';openComposer.selectionStart=openComposer.selectionEnd=6;heart.onclick();assert.equal(descendants(root).find(x=>x.tagName==='TEXTAREA').value,'Hello 💖');assert.doesNotMatch(root.textContent,/tools|operational|setup/i);});
test('single-role empty state keeps only the Theater hero and role title',async()=>{const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'empty',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[]}]})});await settle();assert.match(root.textContent,/House Goblin/);assert.doesNotMatch(root.textContent,/when you are ready|A charismatic host|Enter to send|Shift\+Enter/i);assert.equal(descendants(root).filter(x=>x.tagName==='IMG'&&x.attributes.get('alt')==='Theater').length,1);});
test('control enables generic model controls and renders attributed group replies',async()=>{const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,models:[{connectionId:'core',model:'reasoner',provider:'openai',label:'Reasoner',reasoningEfforts:['low','high'],defaultReasoningEffort:'high',supportsTemperature:true,defaultTemperature:0.6}],roles:[...bootstrap.roles,{id:'mara',name:'Mara',soul:'# SOUL',avatar:'M'}],conversations:[{id:'group',title:'Night Shift',roleId:'house-goblin',roleIds:['house-goblin','mara'],connectionId:'core',model:'reasoner',effort:'high',temperature:0.6,messages:[{id:'u',role:'user',content:'Hello cast.',createdAt:'2026-10-21T12:00:00Z'},{id:'a1',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',content:'Welcome.',createdAt:'2026-10-21T12:00:01Z'},{id:'a2',role:'assistant',roleId:'mara',roleName:'Mara',content:'Take a seat.',createdAt:'2026-10-21T12:00:02Z'}]}]})});await settle();const nodes=descendants(root),effort=nodes.find(x=>x.tagName==='SELECT'&&x.attributes.get('aria-label')==='Effort'),temperature=nodes.find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-label')==='Temperature'),composer=nodes.find(x=>x.tagName==='TEXTAREA');assert.equal(effort.disabled,false);assert.equal(temperature.disabled,false);assert.equal(temperature.attributes.get('value'),'0.6');assert.equal(composer.attributes.get('placeholder'),'Message the group…');assert.match(root.textContent,/House Goblin/);assert.match(root.textContent,/Mara/);assert.match(root.textContent,/Welcome\./);assert.match(root.textContent,/Take a seat\./);});
test('settings uses primary and overflow surfaces for SOUL roles',async()=>{assert.deepEqual(settingsSections,[{id:'profile',label:'Operator profile'},{id:'roles',label:'Roles'}]);const primaryRoot=new FakeNode('div');const overflowRoot=new FakeNode('div');const calls=[];const cleanup=mountSettings({section:'roles',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});return bootstrap;}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(primaryRoot.textContent,/Edit House Goblin/);assert.match(primaryRoot.textContent,/SOUL/);assert.match(overflowRoot.textContent,/Saved roles/);assert.match(overflowRoot.textContent,/House Goblin/);assert.doesNotMatch(primaryRoot.textContent,/character card|scene setup/i);const signal=calls[0].init.signal;cleanup();assert.equal(signal.aborted,true);});


test('role Settings persists Forge permission and honestly gates unavailable Forge',async()=>{const primaryRoot=new FakeNode('div'),overflowRoot=new FakeNode('div'),calls=[];mountSettings({section:'roles',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});if(path==='/bootstrap')return bootstrap;return{role:{...bootstrap.roles[0],allowForgeImages:true}};}});await settle();let toggle=descendants(primaryRoot).find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-describedby')==='theater-role-forge-help');assert.equal(toggle.disabled,false);assert.equal(toggle.checked,false);toggle.checked=true;const form=descendants(primaryRoot).find(x=>x.tagName==='FORM');form.onsubmit({preventDefault(){}});await settle();assert.equal(calls[1].path,'/roles/house-goblin');assert.deepEqual(JSON.parse(calls[1].init.body),{name:'House Goblin',soul:'# SOUL\nA charismatic host.',allowForgeImages:true,avatar:'H'});toggle=descendants(primaryRoot).find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-describedby')==='theater-role-forge-help');assert.equal(toggle.checked,true);const unavailablePrimary=new FakeNode('div'),unavailableOverflow=new FakeNode('div');mountSettings({section:'roles',primary:{replace:nodes=>unavailablePrimary.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>unavailableOverflow.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async()=>({...bootstrap,forgeImages:{available:false,reason:'No image model selected.'}})});await settle();toggle=descendants(unavailablePrimary).find(x=>x.tagName==='INPUT'&&x.attributes.get('aria-describedby')==='theater-role-forge-help');assert.equal(toggle.disabled,true);assert.match(unavailablePrimary.textContent,/No image model selected/);});

test('202 turn response converges optimistic operator text and leaves drafting open while preventing duplicate send',async()=>{const root=new FakeNode('div'),calls=[];let resolveTurn,resolveReconcile;const turn=new Promise(resolve=>{resolveTurn=resolve}),reconcile=new Promise(resolve=>{resolveReconcile=resolve});const conversation={id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[]};const pending={...conversation,messages:[{id:'canonical-user',role:'user',content:'Hello now',createdAt:'2026-10-21T12:00:00Z'},{id:'generation',type:'text_generation',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',content:'',status:'pending',jobId:null,createdAt:'2026-10-21T12:00:01Z'}]};mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations:[conversation]};if(path.endsWith('/turn'))return turn;return reconcile;}});await settle();let composer=descendants(root).find(x=>x.tagName==='TEXTAREA');composer.value='Hello now';composer.oninput();descendants(root).find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Send message').onclick();assert.match(root.textContent,/Hello now/);assert.equal(descendants(root).find(x=>x.tagName==='TEXTAREA').value,'');resolveTurn({conversation:pending});await settle();assert.equal(descendants(root).filter(x=>x.className.includes('theater-bubble')&&x.textContent==='Hello now').length,1);assert.match(root.textContent,/House Goblin ·/);assert.match(root.textContent,/Writing…/);composer=descendants(root).find(x=>x.tagName==='TEXTAREA');composer.value='Draft while waiting';composer.oninput();const send=descendants(root).find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Send message');assert.equal(composer.disabled,false);assert.equal(send.disabled,true);assert.match(send.attributes.get('title'),/current reply/);assert.equal(calls.filter(call=>call.path.endsWith('/turn')).length,1);resolveReconcile({conversation:{...conversation,messages:[...pending.messages.slice(0,1),{id:'reply',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',content:'Hello back',createdAt:'2026-10-21T12:00:02Z'}]}});await settle();assert.match(root.textContent,/Hello back/);assert.doesNotMatch(root.textContent,/Writing…/);assert.equal(descendants(root).find(x=>x.tagName==='TEXTAREA').value,'Draft while waiting');assert.equal(descendants(root).find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Send message').disabled,false);});

test('failed send removes optimistic message and restores text without overwriting a newer draft',async()=>{for(const newerDraft of ['', 'Something newer']){const root=new FakeNode('div');let rejectTurn;const turn=new Promise((resolve,reject)=>{rejectTurn=reject});const conversation={id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[]};mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[conversation]}:turn});await settle();let composer=descendants(root).find(x=>x.tagName==='TEXTAREA');composer.value='Original';composer.oninput();descendants(root).find(x=>x.tagName==='BUTTON'&&x.attributes.get('aria-label')==='Send message').onclick();composer=descendants(root).find(x=>x.tagName==='TEXTAREA');if(newerDraft){composer.value=newerDraft;composer.oninput();}rejectTurn(new Error('provider_failed'));await settle();assert.equal(descendants(root).find(x=>x.tagName==='TEXTAREA').value,newerDraft||'Original');assert.equal(descendants(root).filter(x=>x.className.includes('theater-bubble')&&x.textContent==='Original').length,0);assert.match(root.textContent,/provider failed/);}});

test('inline Forge image states retain role attribution and render only completed preview URLs',async()=>{const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,roles:[...bootstrap.roles,{id:'mara',name:'Mara',soul:'# SOUL',avatar:'M'}],conversations:[{id:'c',title:'Images',roleId:'house-goblin',roleIds:['house-goblin','mara'],connectionId:'local',model:'stheno',messages:[{id:'p',type:'forge_image',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',prompt:'Pending scene',status:'pending',jobId:null,createdAt:'2026-10-21T12:00:00Z'},{id:'f',type:'forge_image',role:'assistant',roleId:'mara',roleName:'Mara',prompt:'Failed scene',status:'failed',error:'The paint caught fire.',createdAt:'2026-10-21T12:00:01Z'},{id:'d',type:'forge_image',role:'assistant',roleId:'mara',roleName:'Mara',prompt:'Moonlit stage',status:'completed',previewUrl:'/api/forge/jobs/j/artifacts/a',createdAt:'2026-10-21T12:00:02Z'}]}]})});await settle();assert.match(root.textContent,/House Goblin/);assert.match(root.textContent,/Mara/);assert.match(root.textContent,/Creating image…/);assert.match(root.textContent,/The paint caught fire\./);const image=descendants(root).find(x=>x.tagName==='IMG'&&x.attributes.get('src')==='/api/forge/jobs/j/artifacts/a');assert.ok(image);assert.match(image.attributes.get('alt'),/Mara.*Moonlit stage/);assert.doesNotMatch(root.textContent,/Pending scene|Moonlit stage/);});

test('pending text generation resumes after reload, advances group attribution, then starts Forge reconciliation',async()=>{const root=new FakeNode('div'),calls=[];const roles=[...bootstrap.roles,{id:'mara',name:'Mara',soul:'# SOUL',avatar:'M'}];const firstPending={id:'c',title:'Night Shift',roleId:'house-goblin',roleIds:['house-goblin','mara'],connectionId:'local',model:'stheno',messages:[{id:'u',role:'user',content:'Begin.',createdAt:'2026-10-21T12:00:00Z'},{id:'g1',type:'text_generation',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',content:'',status:'pending',jobId:'job-1',createdAt:'2026-10-21T12:00:01Z'}]};const secondPending={...firstPending,messages:[firstPending.messages[0],{id:'a1',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',content:'First turn.',createdAt:'2026-10-21T12:00:02Z'},{id:'g2',type:'text_generation',role:'assistant',roleId:'mara',roleName:'Mara',content:'',status:'pending',jobId:null,createdAt:'2026-10-21T12:00:03Z'}]};const forgePending={...firstPending,messages:[firstPending.messages[0],secondPending.messages[1],{id:'a2',role:'assistant',roleId:'mara',roleName:'Mara',content:'Second turn.',createdAt:'2026-10-21T12:00:04Z'},{id:'i',type:'forge_image',role:'assistant',roleId:'mara',roleName:'Mara',prompt:'Stage',status:'pending',jobId:null,createdAt:'2026-10-21T12:00:05Z'}]};const complete={...forgePending,messages:forgePending.messages.map(message=>message.id==='i'?{...message,status:'completed',previewUrl:'/preview.png'}:message)};const cleanup=mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,roles,conversations:[firstPending]};if(path.endsWith('/generation/reconcile'))return{conversation:calls.filter(call=>call.path.endsWith('/generation/reconcile')).length===1?secondPending:forgePending};return{conversation:complete};}});await settle();await settle();assert.equal(calls[1].path,'/conversations/c/generation/reconcile');assert.match(root.textContent,/Taking turns…/);assert.match(root.textContent,/Mara ·/);const realSetTimeout=globalThis.setTimeout;try{await new Promise(resolve=>realSetTimeout(resolve,1850));await settle();assert.equal(calls[2].path,'/conversations/c/generation/reconcile');await new Promise(resolve=>realSetTimeout(resolve,1850));await settle();assert.equal(calls[3].path,'/conversations/c/forge/reconcile');assert.ok(descendants(root).some(x=>x.tagName==='IMG'&&x.attributes.get('src')==='/preview.png'));}finally{cleanup();}});

test('failed text generation renders an attributed alert and stops polling',async()=>{const root=new FakeNode('div'),calls=[];const realSetTimeout=globalThis.setTimeout,realClearTimeout=globalThis.clearTimeout,timers=[];globalThis.setTimeout=fn=>{const handle={fn};timers.push(handle);return handle};globalThis.clearTimeout=handle=>{const index=timers.indexOf(handle);if(index>=0)timers.splice(index,1)};const pending={id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'g',type:'text_generation',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',content:'',status:'pending',jobId:'job-1',createdAt:'2026-10-21T12:00:00Z'}]};try{const cleanup=mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations:[pending]};return{conversation:{...pending,messages:[{...pending.messages[0],status:'failed',error:'Local model timed out.'}]}};}});await settle();await settle();assert.equal(calls[1].path,'/conversations/c/generation/reconcile');assert.match(root.textContent,/House Goblin ·/);assert.match(root.textContent,/Local model timed out\./);const alert=descendants(root).find(x=>x.className.includes('theater-generation-state failed'));assert.equal(alert?.attributes.get('role'),'alert');assert.equal(timers.length,0);assert.doesNotMatch(root.textContent,/Writing…/);cleanup();}finally{globalThis.setTimeout=realSetTimeout;globalThis.clearTimeout=realClearTimeout;}});

test('generation state CSS stays bounded on mobile and honors reduced motion',async()=>{const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,conversations:[]})});await settle();const css=descendants(root).find(x=>x.tagName==='STYLE').textContent;assert.match(css,/\.theater-generation-state\{[^}]*max-width:100%[^}]*overflow-wrap:anywhere/);assert.match(css,/@media\(max-width:700px\)/);assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{[^}]*\.theater-generation-state\.pending::before/);});

test('pending Forge jobs reconcile immediately after reload',async()=>{const root=new FakeNode('div'),calls=[];const pending={id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'i',type:'forge_image',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',prompt:'Stage',status:'pending',jobId:'job-1',createdAt:'2026-10-21T12:00:00Z'}]};mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations:[pending]};return{conversation:{...pending,messages:[{...pending.messages[0],status:'completed',previewUrl:'/preview.png'}]}};}});await settle();await settle();assert.equal(calls[1].path,'/conversations/c/forge/reconcile');assert.ok(descendants(root).some(x=>x.tagName==='IMG'&&x.attributes.get('src')==='/preview.png'));});


test('pending Forge messages without a job receipt retry reconciliation after reload',async()=>{const root=new FakeNode('div'),calls=[];const pending={id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'i',type:'forge_image',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',prompt:'Stage',status:'pending',jobId:null,createdAt:'2026-10-21T12:00:00Z'}]};const cleanup=mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations:[pending]};return{conversation:{...pending,messages:[{...pending.messages[0],status:'failed',jobId:'job-recovered',error:'provider_failed'}]}};}});await settle();await settle();assert.equal(calls[1].path,'/conversations/c/forge/reconcile');cleanup();});

test('an in-flight Forge reconcile cannot recreate polling after teardown',async()=>{const root=new FakeNode('div'),pending={id:'c',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'i',type:'forge_image',role:'assistant',roleId:'house-goblin',roleName:'House Goblin',prompt:'Stage',status:'pending',jobId:'job-1',createdAt:'2026-10-21T12:00:00Z'}]};let resolveReconcile;const reconcileResult=new Promise(resolve=>{resolveReconcile=resolve});const realSetTimeout=globalThis.setTimeout,realClearTimeout=globalThis.clearTimeout,timers=new Set();globalThis.setTimeout=fn=>{const handle={fn};timers.add(handle);return handle};globalThis.clearTimeout=handle=>timers.delete(handle);try{const cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[pending]}:reconcileResult});await settle();assert.equal(timers.size,1);cleanup();assert.equal(timers.size,0);resolveReconcile({conversation:pending});await settle();assert.equal(timers.size,0);assert.equal(root.children.length,0);}finally{globalThis.setTimeout=realSetTimeout;globalThis.clearTimeout=realClearTimeout;}});

test('ordinary role and operator messages render safe Markdown',async()=>{const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'markdown',title:'House Goblin',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'u',role:'user',content:'*operator action*\n\nSecond operator paragraph',createdAt:'2026-10-21T12:00:00Z'},{id:'a',role:'assistant',content:'*leans into the light*\n\nWelcome to **Theater**.\nNext line\n\n<script>alert("nope")</script>\n\n<span onclick="evil()">Safe words</span>',createdAt:'2026-10-21T12:00:01Z'}]}]})});await settle();const nodes=descendants(root),roleMessage=nodes.find(x=>x.className==='theater-message role'),operatorMessage=nodes.find(x=>x.className==='theater-message operator'),roleBubble=roleMessage.children.flatMap(descendants).find(x=>x.className==='theater-bubble'),operatorBubble=operatorMessage.children.flatMap(descendants).find(x=>x.className==='theater-bubble');const emphasis=descendants(roleBubble).find(x=>x.tagName==='EM'),strong=descendants(roleBubble).find(x=>x.tagName==='STRONG'),paragraphs=descendants(roleBubble).filter(x=>x.tagName==='P');assert.equal(emphasis.textContent,'leans into the light');assert.equal(strong.textContent,'Theater');assert.equal(paragraphs.length,3);assert.ok(descendants(roleBubble).some(x=>x.tagName==='BR'));assert.equal(descendants(roleBubble).some(x=>['SCRIPT','SPAN'].includes(x.tagName)),false);assert.doesNotMatch(roleBubble.textContent,/alert|nope|onclick|evil/);assert.match(roleBubble.textContent,/Safe words/);assert.equal(descendants(operatorBubble).find(x=>x.tagName==='EM').textContent,'operator action');assert.equal(descendants(operatorBubble).filter(x=>x.tagName==='P').length,2);});


test('operator profile Settings is separate from roles and persists Theater-only context',async()=>{const primaryRoot=new FakeNode('div'),overflowRoot=new FakeNode('div'),calls=[];mountSettings({section:'profile',primary:{replace:nodes=>primaryRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},overflow:{replace:nodes=>overflowRoot.replaceChildren(...(Array.isArray(nodes)?nodes:[nodes]))},api:async(path,init)=>{if(path.endsWith('/reference-image'))return{ok:true,...(path.startsWith('/roles/')?{roleId:path.split('/')[2]}:{}),referenceImage:null};calls.push({path,init});if(path==='/bootstrap')return bootstrap;return{ok:true,operatorProfile:{name:'Pixie',profile:'Magenta menace.'}};}});await settle();assert.equal(calls[0].path,'/bootstrap');assert.match(primaryRoot.textContent,/Theater operator profile/);assert.match(primaryRoot.textContent,/separate from your normal Burrow identity/i);assert.equal(overflowRoot.children.length,0);const name=descendants(primaryRoot).find(x=>x.attributes.get('name')==='name'),profile=descendants(primaryRoot).find(x=>x.attributes.get('name')==='profile');assert.equal(name.value,'Rob');assert.match(profile.value,/goblin theater/);name.value='Pixie';profile.value='Magenta menace.';descendants(primaryRoot).find(x=>x.tagName==='FORM').onsubmit({preventDefault(){}});await settle();assert.equal(calls[1].path,'/operator-profile');assert.equal(calls[1].init.method,'PUT');assert.deepEqual(JSON.parse(calls[1].init.body),{name:'Pixie',profile:'Magenta menace.',avatar:''});assert.match(primaryRoot.textContent,/profile saved/);});

test('conversation actions rename, archive, restore, and delete while preserving a sensible selection',async()=>{const root=new FakeNode('div'),calls=[];let conversations=[{id:'first',title:'First scene',titleSource:'automatic',archivedAt:null,roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[]},{id:'second',title:'Old scene',titleSource:'manual',archivedAt:'2026-10-20T00:00:00Z',roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[]}];globalThis.prompt=()=> 'Renamed scene';const api=async(path,init={})=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations};if(init.method==='PUT'){const patch=JSON.parse(init.body),id=path.split('/').at(-1),current=conversations.find(x=>x.id===id);const conversation={...current,...('title'in patch?{title:patch.title,titleSource:'manual'}:{}),...('archived'in patch?{archivedAt:patch.archived?'2026-10-22T00:00:00Z':null}:{})};conversations=conversations.map(x=>x.id===id?conversation:x);return{conversation}}if(init.method==='DELETE'){conversations=conversations.filter(x=>x.id!==path.split('/').at(-1));return{ok:true}}};mountControl({root,api});await settle();let actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Rename').onclick();await settle();assert.equal(JSON.parse(calls.at(-1).init.body).title,'Renamed scene');assert.match(root.textContent,/Renamed scene/);actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Archive').onclick();await settle();assert.deepEqual(JSON.parse(calls.at(-1).init.body),{archived:true});assert.match(root.textContent,/Archived conversation/);assert.match(root.textContent,/Archived — Renamed scene/);actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Restore').onclick();await settle();assert.deepEqual(JSON.parse(calls.at(-1).init.body),{archived:false});actions=descendants(root).filter(x=>x.tagName==='BUTTON');actions.find(x=>x.textContent==='Delete').onclick();descendants(root).find(x=>x.textContent==='Delete conversation'&&x.tagName==='BUTTON').onclick();await settle();assert.equal(calls.at(-1).init.method,'DELETE');assert.match(root.textContent,/Old scene/);assert.doesNotMatch(root.textContent,/Renamed scene/);});

test('pending text or Forge work disables destructive conversation actions honestly',async()=>{for(const message of [{type:'text_generation',status:'pending'},{type:'forge_image',status:'pending'}]){const root=new FakeNode('div'),pending={id:'pending',title:'Busy scene',roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[{id:'work',role:'assistant',...message}]};const cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[pending]}:{conversation:pending}});await settle();for(const label of ['Rename','Archive','Delete']){const action=descendants(root).find(x=>x.tagName==='BUTTON'&&x.textContent===label);assert.equal(action.disabled,true);assert.match(action.title,/text or image work/);}cleanup();}});

test('deleting the final conversation makes an in-use role removable through Settings',async()=>{const root=new FakeNode('div'),calls=[];const conversation={id:'only',title:'Only scene',roleId:'house-goblin',roleIds:['house-goblin'],connectionId:'local',model:'stheno',messages:[]};mountControl({root,api:async(path,init)=>{calls.push({path,init});if(path==='/bootstrap')return{...bootstrap,conversations:[conversation]};return{ok:true};}});await settle();descendants(root).find(x=>x.tagName==='BUTTON'&&x.textContent==='Delete').onclick();descendants(root).find(x=>x.textContent==='Delete conversation'&&x.tagName==='BUTTON').onclick();await settle();assert.equal(calls.at(-1).path,'/conversations/only');assert.match(root.textContent,/A different role\. The same conversation\./);});


test('composer recalls only this conversation user text and restores the unsent draft',async()=>{
 const root=new FakeNode('div');const messages=[{role:'user',content:'First'},{role:'assistant',content:'Not input history'},{role:'user',content:'  '},{role:'user',content:'Second\nline'}];
 mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'a',roleId:'house-goblin',messages},{id:'b',roleId:'house-goblin',messages:[{role:'user',content:'Other conversation'}]}]})});await settle();
 let input=descendants(root).find(x=>x.tagName==='TEXTAREA');
 const key=(key,start=input.value.length,end=start,extra={})=>{input.setSelectionRange(start,end);let prevented=false;input.onkeydown({key,...extra,preventDefault(){prevented=true}});return prevented};
 input.value='Unsent';input.oninput();assert.equal(key('ArrowUp',2),false);assert.equal(key('ArrowUp',0,2),false);assert.equal(key('ArrowUp',0,0,{isComposing:true}),false);
 assert.equal(key('ArrowUp',0),true);assert.equal(input.value,'Second\nline');assert.equal(key('ArrowUp'),true);assert.equal(input.value,'First');key('ArrowUp');assert.equal(input.value,'First');
 assert.equal(key('ArrowDown',0),false);key('ArrowDown');assert.equal(input.value,'Second\nline');key('ArrowDown');assert.equal(input.value,'Unsent');assert.equal(key('ArrowDown'),false);
 key('ArrowUp',0);input.value='Edited recall';input.oninput();assert.equal(key('ArrowDown'),false);key('ArrowUp',0);
 const selector=descendants(root).find(x=>x.attributes.get('aria-label')==='Conversation');selector.value='b';selector.onchange();input=descendants(root).find(x=>x.tagName==='TEXTAREA');key('ArrowUp',0);assert.equal(input.value,'Other conversation');key('ArrowDown');assert.equal(input.value,'');
});

test('composer history leaves empty transcripts alone and updates send availability',async()=>{
 for(const messages of [[],[{role:'assistant',content:'Only assistant'}],[{role:'user',content:'Recall me'}]]){
 const root=new FakeNode('div');mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'c',roleId:'house-goblin',messages}]})});await settle();const input=descendants(root).find(x=>x.tagName==='TEXTAREA');input.setSelectionRange(0,0);let prevented=false;input.onkeydown({key:'ArrowUp',preventDefault(){prevented=true}});assert.equal(prevented,messages[0]?.role==='user');assert.equal(descendants(root).find(x=>x.attributes.get('aria-label')==='Send message').disabled,!prevented);
 }
});

test('copy actions copy exact user and role text, not markup, attribution, or generation state',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');const writes=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>writes.push(text)}}});
 try{const root=new FakeNode('div');const cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'c',roleId:'house-goblin',messages:[{role:'user',content:'Hello\nthere'},{role:'assistant',content:'**Welcome**\n\n*waves*'},{type:'text_generation',role:'assistant',status:'failed',error:'No reply'},{type:'forge_image',role:'assistant',status:'failed'}, {role:'assistant',content:''}]}]})});await settle();const copies=descendants(root).filter(x=>x.attributes.get('aria-label')?.startsWith('Copy message from'));assert.equal(copies.length,2);await copies[0].onclick();await copies[1].onclick();assert.deepEqual(writes,['Hello\nthere','**Welcome**\n\n*waves*']);assert.match(root.textContent,/Copied/);cleanup();}finally{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;}
});

test('copy waits for clipboard success and reports denied clipboard honestly',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');let resolve;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:()=>new Promise(r=>{resolve=r})}}});
 try{const root=new FakeNode('div');const cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'c',roleId:'house-goblin',messages:[{role:'assistant',content:'Reply'}]}]})});await settle();const copy=descendants(root).find(x=>x.attributes.get('aria-label')?.startsWith('Copy message from'));const pending=copy.onclick();assert.equal(copy.disabled,true);assert.doesNotMatch(root.textContent,/Copied/);resolve();await pending;assert.equal(copy.disabled,false);assert.match(root.textContent,/Copied/);navigator.clipboard.writeText=async()=>{throw new Error('denied')};await copy.onclick();assert.match(root.textContent,/Could not copy message/);assert.doesNotMatch(root.textContent,/Copied/);assert.equal(copy.disabled,false);cleanup();}finally{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;}
});

 test('delete uses a themed confirmation and cancellation never deletes',async()=>{const root=new FakeNode('div'),calls=[];globalThis.confirm=()=>{throw new Error('Native confirmation must not open')};mountControl({root,api:async(path,init)=>{calls.push({path,init});return {...bootstrap,conversations:[{id:'c',title:'<Long scene>',roleId:'house-goblin',messages:[]}]}}});await settle();const open=()=>descendants(root).find(x=>x.tagName==='BUTTON'&&x.textContent==='Delete').onclick();open();let dialog=descendants(root).find(x=>x.tagName==='DIALOG');assert.ok(dialog);assert.equal(dialog.attributes.get('aria-labelledby'),'theater-delete-title');assert.match(dialog.textContent,/<Long scene>/);assert.match(dialog.textContent,/cannot be undone/);assert.equal(calls.length,1);descendants(dialog).find(x=>x.textContent==='Cancel'&&x.tagName==='BUTTON').onclick();assert.equal(descendants(root).some(x=>x.tagName==='DIALOG'),false);open();dialog=descendants(root).find(x=>x.tagName==='DIALOG');let prevented=false;dialog.oncancel({preventDefault(){prevented=true}});assert.equal(prevented,true);assert.equal(descendants(root).some(x=>x.tagName==='DIALOG'),false);assert.equal(calls.length,1);});
 test('failed confirmed deletion keeps the conversation and reports the error',async()=>{const root=new FakeNode('div');let deletes=0;mountControl({root,api:async(path,init)=>{if(path==='/bootstrap')return {...bootstrap,conversations:[{id:'c',title:'Keep me',roleId:'house-goblin',messages:[]}]};if(init.method==='DELETE'){deletes++;throw new Error('delete_failed')}}});await settle();descendants(root).find(x=>x.tagName==='BUTTON'&&x.textContent==='Delete').onclick();const confirm=descendants(root).find(x=>x.tagName==='BUTTON'&&x.textContent==='Delete conversation');confirm.onclick();await settle();assert.equal(deletes,1);assert.match(root.textContent,/Keep me/);assert.match(root.textContent,/delete failed/);assert.equal(descendants(root).some(x=>x.tagName==='DIALOG'),false);});

test('whole conversation copy preserves speaker order and Markdown without drafts or generation placeholders',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),writes=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>writes.push(text)}}});
 try{const root=new FakeNode('div'),cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'c',roleId:'house-goblin',messages:[{role:'user',content:'Hello\nthere'},{role:'assistant',roleName:'Mara',content:'**Welcome**'},{role:'assistant',content:'Take a seat.'},{type:'text_generation',status:'pending'},{type:'forge_image',status:'failed'},{role:'assistant',content:''}]}]})});await settle();const input=descendants(root).find(x=>x.tagName==='TEXTAREA');input.value='Unsent draft';input.oninput();const copy=descendants(root).find(x=>x.attributes.get('aria-label')==='Copy conversation');assert.equal(copy.disabled,false);await copy.onclick();assert.deepEqual(writes,['## Rob\n\nHello\nthere\n\n## Mara\n\n**Welcome**\n\n## House Goblin\n\nTake a seat.']);assert.match(root.textContent,/Conversation copied/);navigator.clipboard.writeText=async()=>{throw new Error('denied')};await copy.onclick();assert.match(root.textContent,/Could not copy conversation/);assert.doesNotMatch(root.textContent,/Conversation copied/);assert.equal(input.value,'Unsent draft');cleanup();}finally{if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;}
});
test('whole conversation copy is disabled for empty conversations',async()=>{const root=new FakeNode('div'),cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'empty',roleId:'house-goblin',messages:[]}]})});await settle();assert.equal(descendants(root).find(x=>x.attributes.get('aria-label')==='Copy conversation').disabled,true);cleanup();});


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

test('transient reconciliation errors retry and preserve the live composer and caret until completion',async()=>{
 for(const type of ['text_generation','forge_image']){
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout,timers=new Set();
 globalThis.setTimeout=fn=>{const handle={fn};timers.add(handle);return handle};globalThis.clearTimeout=h=>timers.delete(h);
 let cleanup;
 try{
 const root=new FakeNode('div'),pending={id:'c',roleId:'house-goblin',messages:[{type,status:'pending',role:'assistant'}]};let calls=0;
 cleanup=mountControl({root,api:async path=>{if(path==='/bootstrap')return {...bootstrap,conversations:[pending]};calls++;if(calls===1)throw new Error('network_error');return {conversation:calls===2?pending:{...pending,messages:[{role:'assistant',content:'Completed'}]}}}});
 await settle();assert.match(root.textContent,/network error/);assert.equal(timers.size,1);
 const input=descendants(root).find(n=>n.tagName==='TEXTAREA');input.value='Draft while waiting';input.oninput();input.focus();input.setSelectionRange(2,7);input.selectionDirection='backward';
 const tick=async()=>{const handle=[...timers][0];timers.delete(handle);handle.fn();await settle()};
 await tick();assert.equal(descendants(root).find(n=>n.tagName==='TEXTAREA'),input);assert.equal(document.activeElement,input);assert.equal(input.value,'Draft while waiting');assert.equal(input.selectionStart,2);assert.equal(input.selectionEnd,7);assert.doesNotMatch(root.textContent,/network error/);assert.equal(timers.size,1);
 await tick();assert.match(root.textContent,/Completed/);assert.equal(timers.size,0);assert.equal(descendants(root).find(n=>n.tagName==='TEXTAREA'),input);assert.equal(document.activeElement,input);cleanup();
 }finally{cleanup?.();globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear}
 }
});

test('Group Cancel is a callable close action and never creates a conversation',async()=>{
 const root=new FakeNode('div'),calls=[];const cleanup=mountControl({root,api:async path=>{calls.push(path);return {...bootstrap,roles:[...bootstrap.roles,{id:'second',name:'Second'}]}}});await settle();
 descendants(root).find(n=>n.tagName==='BUTTON'&&n.textContent==='Group Chat').onclick();
 const cancel=descendants(root).find(n=>n.tagName==='BUTTON'&&n.textContent==='Cancel');assert.equal(typeof cancel.onclick,'function');cancel.onclick();assert.equal(descendants(root).some(n=>n.attributes.get('role')==='dialog'),false);assert.deepEqual(calls,['/bootstrap']);cleanup();
});

test('chat refresh preserves reading position and follows only when at the bottom',async()=>{
 const root=new FakeNode('div');const cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[{id:'a',roleId:'house-goblin',messages:[{role:'user',content:'Long conversation'}]},{id:'b',roleId:'house-goblin',messages:[]}]})});await settle();
 const area=()=>root.querySelector('.theater-messages');const refresh=()=>descendants(root).find(x=>x.attributes.get('aria-label')==='Insert emoji').onclick();
 let messages=area();messages.scrollHeight=2000;messages.clientHeight=500;messages.scrollTop=640;messages.onscroll();refresh();assert.equal(area().scrollTop,640);
 // Late image loads must not pull an operator away from older text.
 area().scrollHeight=2400;area().listeners.get('load')();assert.equal(area().scrollTop,640);
 messages=area();messages.clientHeight=500;messages.scrollTop=1900;messages.onscroll();refresh();messages=area();messages.scrollHeight=2800;messages.listeners.get('load')();assert.equal(messages.scrollTop,2800);
 // Returning to a conversation restores its own reading position.
 messages.scrollHeight=3000;messages.clientHeight=500;messages.scrollTop=750;messages.onscroll();let selector=descendants(root).find(x=>x.attributes.get('aria-label')==='Conversation');selector.value='b';selector.onchange();selector=descendants(root).find(x=>x.attributes.get('aria-label')==='Conversation');selector.value='a';selector.onchange();assert.equal(area().scrollTop,750);cleanup();
});

test('send response does not force the chat down after the operator scrolls up',async()=>{
 const root=new FakeNode('div');let resolveTurn;const conversation={id:'c',roleId:'house-goblin',messages:[{role:'user',content:'Earlier'}]};const cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[conversation]}:new Promise(resolve=>{resolveTurn=resolve})});await settle();const input=descendants(root).find(x=>x.tagName==='TEXTAREA');input.value='New';input.oninput();descendants(root).find(x=>x.attributes.get('aria-label')==='Send message').onclick();const messages=root.querySelector('.theater-messages');messages.scrollHeight=2000;messages.clientHeight=500;messages.scrollTop=300;messages.onscroll();resolveTurn({conversation:{...conversation,messages:[...conversation.messages,{role:'user',content:'New'},{role:'assistant',content:'Reply'}]}});await settle();assert.equal(root.querySelector('.theater-messages').scrollTop,300);cleanup();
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

test('saved role and operator image avatars render in rail and transcript',async()=>{
 const root=new FakeNode('div'), roleAvatar='data:image/png;base64,YQ==', operatorAvatar='data:image/webp;base64,Yg==';
 mountControl({root,api:async()=>({...bootstrap,operator:{name:'Player',avatar:operatorAvatar},roles:bootstrap.roles.map(role=>({...role,avatar:roleAvatar})),conversations:[{id:'c',title:'Avatars',roleId:'house-goblin',connectionId:'local',model:'stheno',messages:[{id:'u',role:'user',content:'Hello',createdAt:'2026-10-25T12:00:00Z'},{id:'a',role:'assistant',roleId:'house-goblin',content:'Welcome',createdAt:'2026-10-25T12:00:01Z'}]}]})});await settle();
 assert.equal(descendants(root).filter(node=>node.tagName==='IMG'&&node.attributes.get('src')===roleAvatar).length,2);
 assert.equal(descendants(root).filter(node=>node.tagName==='IMG'&&node.attributes.get('src')===operatorAvatar).length,1);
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
function catchUpFixture(){
 const oldWindow=globalThis.window,oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout;
 const events=new Map(),docEvents=new Map(),timers=new Set();
 globalThis.window={addEventListener:(k,v)=>events.set(k,v),removeEventListener:(k,v)=>{if(events.get(k)===v)events.delete(k)}};
 document.addEventListener=(k,v)=>docEvents.set(k,v);document.removeEventListener=(k,v)=>{if(docEvents.get(k)===v)docEvents.delete(k)};document.visibilityState='visible';
 globalThis.setTimeout=(fn,ms)=>{const handle={fn,ms};timers.add(handle);return handle};globalThis.clearTimeout=h=>timers.delete(h);
 return {events,docEvents,timers,fire:k=>events.get(k)?.(),visibility:value=>{document.visibilityState=value;docEvents.get('visibilitychange')?.()},tick:async ms=>{const h=[...timers].find(x=>x.ms===ms);assert.ok(h,`timer ${ms}`);timers.delete(h);h.fn();await settle()},restore(){globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;delete document.addEventListener;delete document.removeEventListener;delete document.visibilityState;}};
}
const scene=(id='c',messages=[])=>({id,title:id,roleId:'house-goblin',connectionId:'local',model:'stheno',messages});
const field=(root,label)=>descendants(root).find(n=>n.attributes.get('aria-label')===label);

test('idle stale tab catches up on focus, visibility, reconnect and visible interval without resetting draft or reading position',async()=>{
 const f=catchUpFixture();let cleanup;
 try{
 const root=new FakeNode('div');let snapshot={...bootstrap,conversations:[scene('a'),scene('b',[{role:'assistant',content:'Earlier'}])]};let calls=0;
 cleanup=mountControl({root,api:async()=>{calls++;return structuredClone(snapshot)}});await settle();
 const selector=field(root,'Conversation');selector.value='b';selector.onchange();
 field(root,'Collapse roles').onclick();const input=field(root,'Message');input.value='Keep this draft';input.oninput();input.focus();input.setSelectionRange(2,8);input.selectionDirection='backward';
 let area=root.querySelector('.theater-messages');area.scrollHeight=2500;area.clientHeight=500;area.scrollTop=650;area.onscroll();
 snapshot={...snapshot,conversations:[scene('new'),scene('a'),scene('b',[{role:'assistant',content:'Earlier'},{role:'user',content:'*From another tab*'}])]};
 f.fire('focus');f.fire('online');await settle();assert.equal(calls,2);assert.match(root.textContent,/From another tab/);
 assert.equal(field(root,'Message'),input);assert.equal(input.value,'Keep this draft');assert.equal(input.selectionStart,2);assert.equal(input.selectionEnd,8);assert.equal(input.selectionDirection,'backward');assert.equal(document.activeElement,input);assert.equal(root.querySelector('.theater-messages').scrollTop,650);
 assert.equal(field(root,'Conversation').children.find(n=>n.selected).attributes.get('value'),'b');assert.match(root.querySelector('.theater-shell').className,/rail-collapsed/);
 const unchanged=root.querySelector('.theater-messages');f.fire('online');await settle();assert.equal(root.querySelector('.theater-messages'),unchanged);
 f.visibility('hidden');assert.equal([...f.timers].some(t=>t.ms===10000),false);f.fire('focus');assert.equal(calls,3);
 f.visibility('visible');await settle();assert.equal(calls,4);await f.tick(10000);assert.equal(calls,5);
 cleanup();assert.equal(f.events.size,0);assert.equal(f.docEvents.size,0);assert.equal(f.timers.size,0);
 }finally{cleanup?.();f.restore()}
});

test('catch-up discovers pending work and serializes snapshot reads with reconciliation',async()=>{
 const f=catchUpFixture();let cleanup;
 try{const root=new FakeNode('div');let reads=0,resolveReconcile,completed=false;const calls=[];
 cleanup=mountControl({root,api:async path=>{calls.push(path);if(path==='/bootstrap')return {...bootstrap,conversations:[scene('c',++reads===1?[]:completed?[{role:'assistant',content:'Completed'}]:[{type:'text_generation',role:'assistant',status:'pending'}])]};return new Promise(resolve=>{resolveReconcile=resolve})}});await settle();f.fire('focus');await settle();assert.match(root.textContent,/Writing/);await f.tick(1800);f.fire('online');assert.equal(calls.filter(p=>p==='/bootstrap').length,2);
 completed=true;resolveReconcile({conversation:scene('c',[{role:'assistant',content:'Completed'}])});await settle();assert.match(root.textContent,/Completed/);cleanup();
 }finally{cleanup?.();f.restore()}
});

test('stale snapshot cannot overwrite a newer local mutation and catch-up defers while busy',async()=>{
 const f=catchUpFixture();let cleanup;
 try{const root=new FakeNode('div');let reads=0,resolveSnapshot,resolveTurn;const original=scene();
 cleanup=mountControl({root,api:async path=>{if(path==='/bootstrap'){if(++reads===1)return {...bootstrap,conversations:[original]};return new Promise(resolve=>{resolveSnapshot=resolve})}return new Promise(resolve=>{resolveTurn=resolve})}});await settle();f.fire('focus');
 const input=field(root,'Message');input.value='Local';input.oninput();field(root,'Send message').onclick();f.fire('online');assert.equal(reads,2);
 resolveSnapshot({...bootstrap,conversations:[original]});await settle();assert.match(root.textContent,/Local/);
 resolveTurn({conversation:scene('c',[{role:'user',content:'Local'},{role:'assistant',content:'Newer'}])});await settle();assert.match(root.textContent,/Newer/);assert.equal(reads,3);
 cleanup();resolveSnapshot({...bootstrap,conversations:[original]});await settle();assert.equal(root.children.length,0);assert.equal(f.timers.size,0);
 }finally{cleanup?.();f.restore()}
});

test('catch-up defers during IME and keeps a remotely deleted session draft out of other sessions',async()=>{
 const f=catchUpFixture();let cleanup;
 try{const root=new FakeNode('div');let snapshot={...bootstrap,conversations:[scene()]},reads=0;
 cleanup=mountControl({root,api:async()=>{reads++;return structuredClone(snapshot)}});await settle();const input=field(root,'Message');input.value='Draft';input.oninput();input.listeners.get('compositionstart')();snapshot={...snapshot,conversations:[scene('c',[{role:'assistant',content:'Remote'}])]};f.fire('focus');await settle();assert.equal(reads,1);input.listeners.get('compositionend')();await settle();assert.match(root.textContent,/Remote/);assert.equal(field(root,'Message'),input);
 snapshot={...snapshot,conversations:[scene('other')]};f.fire('online');await settle();assert.equal(field(root,'Message').value,'Draft');assert.match(root.textContent,/Remote/);
 input.value='';input.oninput();await f.tick(10000);assert.doesNotMatch(root.textContent,/Remote/);assert.equal(field(root,'Message').value,'');cleanup();
 }finally{cleanup?.();f.restore()}
});

test('stale reconcile response cannot overwrite a locally submitted turn',async()=>{
 const root=new FakeNode('div');let resolveReconcile;const pending=scene('c',[{type:'forge_image',role:'assistant',status:'pending'}]);
 const cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[pending]}:path.endsWith('/reconcile')?new Promise(resolve=>{resolveReconcile=resolve}):{conversation:scene('c',[{role:'user',content:'New turn'},{role:'assistant',content:'Current reply'}])}});await settle();
 const input=field(root,'Message');input.value='New turn';input.oninput();field(root,'Send message').onclick();await settle();resolveReconcile({conversation:pending});await settle();assert.match(root.textContent,/Current reply/);assert.doesNotMatch(root.textContent,/Creating image/);cleanup();
});

test('operator Markdown uses the same HTML and unsafe-link protections as role text',async()=>{
 const root=new FakeNode('div');const cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[scene('c',[{role:'user',content:'*action*\n\n<script>evil()</script>\n\n<span onclick="evil()">Safe</span> [bad](javascript:evil) ![description](https://example.invalid/tracker.png)\n\n```html\n<b>literal</b>\n```'}])]})});await settle();const message=descendants(root).find(n=>n.className==='theater-message operator');
 assert.equal(descendants(message).some(n=>['SCRIPT','SPAN','IMG'].includes(n.tagName)&&n.attributes.has('onclick')),false);assert.equal(descendants(message).some(n=>n.tagName==='A'),false);assert.equal(descendants(message).some(n=>n.tagName==='IMG'),false);assert.doesNotMatch(message.textContent,/evil\(\)|javascript/);assert.match(message.textContent,/description/);assert.equal(descendants(message).find(n=>n.tagName==='CODE').textContent,'<b>literal</b>');cleanup();
});

test('catch-up retains a deliberately selected secondary role and its conversation',async()=>{
 const f=catchUpFixture();let cleanup;
 try{const root=new FakeNode('div');let snapshot={...bootstrap,roles:[...bootstrap.roles,{id:'second',name:'Second'}],conversations:[scene('a'),{...scene('b'),roleId:'second'}]};cleanup=mountControl({root,api:async()=>structuredClone(snapshot)});await settle();descendants(root).find(n=>n.className==='theater-role'&&n.textContent.startsWith('SSecond')).onclick();snapshot.conversations.unshift(scene('new'));f.fire('focus');await settle();assert.match(descendants(root).find(n=>n.className==='theater-role active').textContent,/Second/);assert.equal(field(root,'Conversation').children.find(n=>n.selected).attributes.get('value'),'b');cleanup();}finally{cleanup?.();f.restore()}
});

test('empty stale view discovers its selected role first remote session without switching to another role',async()=>{
 const f=catchUpFixture();let cleanup;
 try{const root=new FakeNode('div');let snapshot={...bootstrap,conversations:[]};cleanup=mountControl({root,api:async()=>structuredClone(snapshot)});await settle();snapshot={...snapshot,conversations:[{...scene('other'),roleId:'not-selected'}]};f.fire('focus');await settle();assert.equal(field(root,'Message'),undefined);snapshot={...snapshot,conversations:[...snapshot.conversations,scene('first',[{role:'user',content:'Remote first message'}])]};f.fire('online');await settle();assert.match(root.textContent,/Remote first message/);assert.ok(field(root,'Message'));cleanup();}finally{cleanup?.();f.restore()}
});

test('opening older completed illustrations reconciles Gallery once without blocking composer or reloading Theater',async()=>{
 for(const support of [false,true]){
 const root=new FakeNode('div'),calls=[];
 const image={id:'image',type:'forge_image',role:'assistant',status:'completed',jobId:'original',previewUrl:'/saved.png'};
 const cleanup=mountControl({root,api:async path=>{calls.push(path);return path==='/bootstrap'?{...bootstrap,forgeImages:{available:true,galleryPublishing:support},conversations:[scene('c',[image])]}:{conversation:scene('c',[{...image,galleryPublished:true}])}}});
 await settle();await settle();
 assert.deepEqual(calls,support?['/bootstrap','/conversations/c/forge/reconcile']:['/bootstrap']);
 assert.ok(descendants(root).some(n=>n.tagName==='IMG'&&n.attributes.get('src')==='/saved.png'));
 const input=field(root,'Message');input.value='Keep drafting';input.oninput();assert.equal(field(root,'Send message').disabled,false);
 cleanup();
 }
});

test('a permanently missing Gallery source leaves its completed card visible without scheduling endless publication',async()=>{
 const root=new FakeNode('div'),calls=[];
 const image={id:'image',type:'forge_image',role:'assistant',status:'completed',jobId:'deleted',previewUrl:'/saved.png',galleryError:'forge_job_not_found'};
 const cleanup=mountControl({root,api:async path=>{calls.push(path);return {...bootstrap,forgeImages:{available:true,galleryPublishing:true},conversations:[scene('c',[image])]}}});
 await settle();assert.deepEqual(calls,['/bootstrap']);assert.ok(field(root,'Message'));cleanup();
});

test('unchanged and publication-only reconciliation never replace transcript DOM, but receipts stop polling',async()=>{
 const f=catchUpFixture();let cleanup;
 try{
 const root=new FakeNode('div'),image={id:'i',type:'forge_image',role:'assistant',status:'completed',jobId:'j',previewUrl:'/saved.png'};
 const initial=scene('c',[{role:'user',content:'Keep this range'},image]);let resolve,next=initial;
 cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,forgeImages:{available:true,galleryPublishing:true},conversations:[initial]}:new Promise(r=>{resolve=r})});await settle();
 const transcript=root.querySelector('.theater-messages');resolve({conversation:structuredClone(initial)});await settle();assert.equal(root.querySelector('.theater-messages'),transcript);
 await f.tick(1800);next={...initial,updatedAt:'new timestamp',messages:[initial.messages[0],{...image,galleryPublished:true}]};resolve({conversation:next});await settle();
 assert.equal(root.querySelector('.theater-messages'),transcript);assert.equal([...f.timers].some(t=>t.ms===1800),false);
 cleanup();assert.equal(f.docEvents.has('selectionchange'),false);
 }finally{cleanup?.();f.restore()}
});

test('real reconcile changes retain a transcript selection and paint latest data immediately after it clears',async()=>{
 const f=catchUpFixture();let cleanup;
 try{
 const root=new FakeNode('div'),initial=scene('c',[{role:'user',content:'Selected passage'},{id:'i',type:'forge_image',role:'assistant',status:'pending',jobId:'j'}]);let resolve;
 cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[initial]}:new Promise(r=>{resolve=r})});await settle();
 const shell=root.querySelector('.theater-shell'),transcript=root.querySelector('.theater-messages');shell.contains=node=>descendants(shell).includes(node);
 const selection={isCollapsed:false,anchorNode:transcript,focusNode:transcript};window.getSelection=()=>selection;
 const input=field(root,'Message');input.value='Draft';input.oninput();transcript.scrollTop=420;transcript.scrollHeight=2000;transcript.clientHeight=500;transcript.onscroll();
 const next={...initial,messages:[initial.messages[0],{...initial.messages[1],status:'completed',previewUrl:'/finished.png'}]};resolve({conversation:next});await settle();
 assert.equal(root.querySelector('.theater-messages'),transcript);assert.equal(root.querySelector('.theater-image-state').textContent,'Creating image…');
 // No pending work remains to trigger another reconcile. Selection release itself must flush.
 selection.isCollapsed=true;f.docEvents.get('selectionchange')();await settle();
 assert.ok(descendants(root).some(n=>n.attributes.get('src')==='/finished.png'));assert.equal(field(root,'Message'),input);assert.equal(input.value,'Draft');assert.equal(root.querySelector('.theater-messages').scrollTop,420);
 cleanup();
 }finally{cleanup?.();f.restore()}
});

test('reconcile defers through IME and dialogs, including identical later responses, without losing completion',async()=>{
 for(const guard of ['ime','dialog']){
 const f=catchUpFixture();let cleanup;
 try{
 const root=new FakeNode('div'),image={id:'i',type:'forge_image',role:'assistant',status:'completed',jobId:'j',previewUrl:'/before.png'},initial=scene('c',[image]);let resolve;
 cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,roles:[...bootstrap.roles,{id:'other',name:'Other'}],forgeImages:{galleryPublishing:true},conversations:[initial]}:new Promise(r=>{resolve=r})});await settle();
 const input=field(root,'Message');input.value='Still typing';input.oninput();
 if(guard==='ime')input.listeners.get('compositionstart')();else descendants(root).find(n=>n.tagName==='BUTTON'&&n.textContent==='Group Chat').onclick();
 const transcript=root.querySelector('.theater-messages'),dialog=root.querySelector('.theater-dialog');const next={...initial,messages:[{...image,previewUrl:'/after.png'}]};
 resolve({conversation:next});await settle();assert.equal(root.querySelector('.theater-messages'),transcript);if(dialog)assert.equal(root.querySelector('.theater-dialog'),dialog);
 await f.tick(1800);resolve({conversation:structuredClone(next)});await settle();assert.equal(root.querySelector('.theater-messages'),transcript);
 if(guard==='ime')input.listeners.get('compositionend')();else field(root,'Close group chat dialog').onclick();
 assert.ok(descendants(root).some(n=>n.attributes.get('src')==='/after.png'));assert.equal(field(root,'Message'),input);assert.equal(input.value,'Still typing');cleanup();
 }finally{cleanup?.();f.restore()}
 }
});

test('reconcile error feedback waits for selected text to clear and teardown discards deferred paints',async()=>{
 const f=catchUpFixture();let cleanup;
 try{
 const root=new FakeNode('div'),initial=scene('c',[{type:'text_generation',role:'assistant',status:'pending'}]);let reject;
 cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,conversations:[initial]}:new Promise((_,r)=>{reject=r})});await settle();
 const shell=root.querySelector('.theater-shell'),transcript=root.querySelector('.theater-messages');shell.contains=node=>descendants(shell).includes(node);const selection={isCollapsed:false,anchorNode:transcript};window.getSelection=()=>selection;
 reject(new Error('network_error'));await settle();assert.equal(root.querySelector('.theater-messages'),transcript);assert.doesNotMatch(root.textContent,/network error/);
 const onSelection=f.docEvents.get('selectionchange');cleanup();selection.isCollapsed=true;onSelection();await settle();assert.equal(root.children.length,0);assert.equal(f.docEvents.size,0);
 }finally{cleanup?.();f.restore()}
});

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

const uploaded={name:'garden.png',type:'image/png',size:8,encoding:'base64',content:'data:image/png;base64,b3JpZw=='};
function imageFixture(api){const root=new FakeNode('div');const cleanup=mountControl({root,api:async(path,init)=>path==='/bootstrap'?{...bootstrap,models:bootstrap.models.map(m=>({...m,supportsVision:true})),conversations:[scene()]}:api(path,init)});return{root,cleanup}}
const pasteImage=(root,file=uploaded)=>root.querySelector('.theater-chat').onpaste({clipboardData:{items:[{type:file.type,getAsFile:()=>file}]},preventDefault(){}});
test('composer stages upload, clipboard items and dropped images; removes previews and sends image-only original bytes',async()=>{
 const old=globalThis.FileReader;globalThis.FileReader=class{readAsDataURL(file){this.result=file.content;this.onload()}};
 try{const calls=[],f=imageFixture(async(path,init)=>{calls.push({path,init});return{conversation:scene('c',[{role:'user',content:'',attachments:[uploaded]}])}});await settle();
 const chooser=field(f.root,'Choose images');chooser.files=[uploaded];chooser.onchange();await settle();pasteImage(f.root);await settle();f.root.querySelector('.theater-chat').ondrop({dataTransfer:{files:[{...uploaded,type:'image/gif',name:'stage.gif',content:'data:image/gif;base64,b3JpZw=='}]},preventDefault(){}});await settle();
 assert.equal(descendants(f.root).filter(n=>n.className==='theater-image-draft').length,3);field(f.root,'Remove stage.gif').onclick();assert.equal(descendants(f.root).filter(n=>n.className==='theater-image-draft').length,2);assert.equal(field(f.root,'Send message').disabled,false);await field(f.root,'Send message').onclick();await settle();
 assert.deepEqual(JSON.parse(calls[0].init.body),{content:'',attachments:[uploaded,uploaded]});assert.equal(descendants(f.root).filter(n=>n.className==='theater-image-draft').length,0);assert.ok(field(f.root,'Open image: garden.png'));f.cleanup();
 }finally{globalThis.FileReader=old}
});
test('failed image send restores attachments alongside newer text; invalid types and oversize files never read',async()=>{
 const old=globalThis.FileReader;let reads=0;globalThis.FileReader=class{readAsDataURL(file){reads++;this.result=file.content;this.onload()}};
 try{let reject;const f=imageFixture(()=>new Promise((_,r)=>{reject=r}));await settle();pasteImage(f.root,{...uploaded,type:'image/svg+xml'});pasteImage(f.root,{...uploaded,size:22500000});await settle();assert.equal(reads,0);pasteImage(f.root);await settle();const input=field(f.root,'Message');input.value='Original';input.oninput();field(f.root,'Send message').onclick();input.value='Newer draft';input.oninput();reject(Error('provider_failed'));await settle();assert.equal(input.value,'Newer draft');assert.ok(field(f.root,'Remove garden.png'));assert.match(f.root.textContent,/provider failed/);f.cleanup();
 }finally{globalThis.FileReader=old}
});
test('non-vision model disables image picker and explains paste rejection without losing text',async()=>{
 const root=new FakeNode('div'),cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[scene()]})});await settle();assert.equal(field(root,'Choose images').disabled,true);const input=field(root,'Message');input.value='Text remains';input.oninput();pasteImage(root);await settle();assert.match(root.textContent,/vision-capable/);assert.equal(input.value,'Text remains');assert.equal(field(root,'Send message').disabled,false);cleanup();
});
test('persisted uploaded and Forge images share keyboard-accessible close, Escape and focus restoration',async()=>{
 const root=new FakeNode('div'),cleanup=mountControl({root,api:async()=>({...bootstrap,conversations:[scene('c',[{role:'user',content:'',attachments:[uploaded,{content:'data:image/svg+xml;base64,YQ=='}]},{role:'assistant',type:'forge_image',status:'completed',previewUrl:'/saved.png',prompt:'Stage'}])]})});await settle();
 const triggers=descendants(root).filter(n=>n.className==='theater-image-open');assert.equal(triggers.length,2);
 for(const trigger of triggers){trigger.focus();trigger.onclick();let dialog=descendants(root).find(n=>n.tagName==='DIALOG');assert.ok(dialog);assert.equal(document.activeElement.textContent,'Close');dialog.oncancel({preventDefault(){}});assert.equal(document.activeElement,trigger);assert.equal(descendants(root).some(n=>n.tagName==='DIALOG'),false);trigger.onclick();dialog=descendants(root).find(n=>n.tagName==='DIALOG');descendants(dialog).find(n=>n.textContent==='Close'&&n.tagName==='BUTTON').onclick();assert.equal(document.activeElement,trigger)}cleanup();
});
test('slow image reads stay in their original conversation and cannot paint after teardown',async()=>{
 const old=globalThis.FileReader;let finish;globalThis.FileReader=class{readAsDataURL(file){finish=()=>{this.result=file.content;this.onload()}}};
 try{const root=new FakeNode('div'),cleanup=mountControl({root,api:async()=>({...bootstrap,models:bootstrap.models.map(m=>({...m,supportsVision:true})),conversations:[scene('a'),scene('b')]})});await settle();pasteImage(root);assert.equal(field(root,'Send message').disabled,true);const selector=field(root,'Conversation');selector.value='b';selector.onchange();finish();await settle();assert.equal(descendants(root).filter(n=>n.className==='theater-image-draft').length,0);const back=field(root,'Conversation');back.value='a';back.onchange();assert.ok(field(root,'Remove garden.png'));pasteImage(root);cleanup();finish();await settle();assert.equal(root.children.length,0);
 }finally{globalThis.FileReader=old}
});

test('rejected caption and image stay with their conversation across role switches without overwriting newer drafts',async()=>{
 const old=globalThis.FileReader;globalThis.FileReader=class{readAsDataURL(file){this.result=file.content;this.onload()}};
 try{for(const newer of [null,'Newer caption','']){
  const root=new FakeNode('div');let reject;
  const cleanup=mountControl({root,api:async path=>path==='/bootstrap'?{...bootstrap,models:bootstrap.models.map(m=>({...m,supportsVision:true})),roles:[...bootstrap.roles,{id:'second',name:'Second'}],conversations:[scene('a'),{...scene('b'),roleId:'second',roleIds:['second']}]}:new Promise((_,r)=>{reject=r})});
  await settle();pasteImage(root);await settle();let input=field(root,'Message');input.value='Original caption';input.oninput();field(root,'Send message').onclick();
  if(newer!==null){input=field(root,'Message');input.value='Editing';input.oninput();input.value=newer;input.oninput()}
  const selectRole=name=>descendants(root).find(n=>n.tagName==='BUTTON'&&n.className.split(' ').includes('theater-role')&&n.textContent.includes(name)).onclick();
  selectRole('Second');input=field(root,'Message');input.value='B draft';input.oninput();reject(Error('provider_failed'));await settle();
  assert.equal(field(root,'Message').value,'B draft');assert.equal(field(root,'Remove garden.png'),undefined);
  selectRole('House Goblin');assert.equal(field(root,'Message').value,newer===null?'Original caption':newer);assert.ok(field(root,'Remove garden.png'));
  selectRole('Second');assert.equal(field(root,'Message').value,'B draft');cleanup();
 }}finally{globalThis.FileReader=old}
});

test('conversation selector preserves separate unsent captions and images',async()=>{
 const old=globalThis.FileReader;globalThis.FileReader=class{readAsDataURL(file){this.result=file.content;this.onload()}};
 try{const root=new FakeNode('div'),cleanup=mountControl({root,api:async()=>({...bootstrap,models:bootstrap.models.map(m=>({...m,supportsVision:true})),conversations:[scene('a'),scene('b')]})});await settle();
 field(root,'Message').value='A caption';field(root,'Message').oninput();pasteImage(root);await settle();
 const choose=id=>{const selector=field(root,'Conversation');selector.value=id;selector.onchange()};choose('b');assert.equal(field(root,'Message').value,'');field(root,'Message').value='B caption';field(root,'Message').oninput();choose('a');assert.equal(field(root,'Message').value,'A caption');assert.ok(field(root,'Remove garden.png'));choose('b');assert.equal(field(root,'Message').value,'B caption');assert.equal(field(root,'Remove garden.png'),undefined);cleanup();
 }finally{globalThis.FileReader=old}
});

test('mobile image composer has a viewport-bounded scroll container instead of overflowing a hidden host',async()=>{
 const f=imageFixture(async()=>({}));await settle();const css=descendants(f.root).find(n=>n.tagName==='STYLE').textContent;
 assert.match(css,/@media\(max-width:700px\)\{\.theater-shell\{[^}]*height:100%;min-height:0;[^}]*overflow:auto/);
 assert.match(css,/\.theater-composer-wrap\{[^}]*flex-shrink:0/);f.cleanup();
});
