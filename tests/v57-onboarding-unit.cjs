// Test the actual component in the shipped HTML without a browser or Firebase.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../hiring/employee/index.html'),'utf8');
const code=html.slice(html.indexOf('var TC_GT='),html.indexOf('/* ---- v49: was "Submission Progress"'));
let state,focused=0,scrolled=0;
const ref={current:{focus(){focused++},scrollIntoView(){scrolled++}}};
const react={createElement:(type,props,...children)=>({type,props:props||{},children}),cloneElement:(el,props)=>({...el,props:{...el.props,...props}}),Fragment:'fragment'};
const context={p:{default:react,useState(initial){if(state===undefined)state=initial;return [state,v=>{state=typeof v==='function'?v(state):v}]},useRef(){return ref}},window:{matchMedia:()=>({matches:false})}};
vm.createContext(context);vm.runInContext(code,context);
function all(node,fn){if(!node||typeof node!=='object')return [];return [...(fn(node)?[node]:[]),...(node.children||[]).flatMap(n=>all(n,fn))]}
function cls(node,name){return all(node,n=>(n.props?.className||'').split(' ').includes(name))[0]}
function txt(n){return typeof n==='string'?n:(n?.children||[]).map(txt).join('')}
let tree=context.TCInviteRow();
assert.equal(cls(tree,'gt-nx-h').props['aria-expanded'],true);
assert.equal(cls(tree,'gt-nx-b').props.hidden,false);
assert.deepEqual(all(tree,n=>n.props?.className==='gt-resource-link').map(n=>[txt(n),n.props.href,n.props.target,n.props.rel]),[
 ['Mobile','https://gt-communication-hub.aguetterman.chatgpt.site/','_blank','noopener noreferrer'],
 ['Desktop','https://guettermanfinancialgroup.com/gthub','_blank','noopener noreferrer'],
 ['All in one','https://arc.naaleads.com/sign-in','_blank','noopener noreferrer']]);
const right=cls(tree,'gt-right');assert.equal(right.children[0].props.className,'tc-card gt-help');assert.equal(right.children[1].props.className,'gt-next');
cls(tree,'gt-nx-h').props.onClick();tree=context.TCInviteRow();assert.equal(cls(tree,'gt-nx-b').props.hidden,true);
cls(tree,'gt-jump').props.onClick();tree=context.TCInviteRow();assert.equal(cls(tree,'gt-nx-b').props.hidden,false);assert.equal(focused,1);assert.equal(scrolled,1);
assert.ok(html.includes('e===1&&!tcAff()&&p.default.createElement(TCInviteRow,null)'));
console.log('v57: resource links, placement, default expansion, collapse, shortcut, and team scope passed.');
