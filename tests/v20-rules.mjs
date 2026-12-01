/* Run against the Firebase Firestore emulator, never a live project. */
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(process.env.TEST_NODE_MODULES?process.env.TEST_NODE_MODULES+'/package.json':import.meta.url);
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,collection,query,where,updateDoc,Timestamp}=require('firebase/firestore');
const env=await initializeTestEnvironment({projectId:'demo-directme-v20',firestore:{host:'127.0.0.1',port:8089,rules:fs.readFileSync(new URL('../training/firestore.rules',import.meta.url),'utf8')}});
let checks=0;
const pass=async p=>{await assertSucceeds(p);checks++},deny=async p=>{await assertFails(p);checks++};
try {
 await env.withSecurityRulesDisabled(async ctx=>{
  const seed=ctx.firestore();
  for(const [uid,role,team,status] of [['manager','employer','A','active'],['legacy-manager','Manager','A','active'],['employee','employee','A','active'],['disabled','employer','A','disabled'],['other','employer','B','active']])await setDoc(doc(seed,'users',uid),{name:uid,email:uid+'@test.example',role,teamId:team,status});
 });
 const db=uid=>env.authenticatedContext(uid).firestore(),manager=db('manager'),employee=db('employee'),other=db('other'),disabled=db('disabled'),guest=env.unauthenticatedContext().firestore();
 const profile=(over={})=>({firstName:'Ada',lastName:'Lovelace',name:'Ada Lovelace',email:'ada@test.example',role:'employee',teamId:'A',status:'active',createdBy:'manager',createdAt:Timestamp.now(),createdAtMs:Date.now(),provisioningId:'attempt',...over});
 await pass(getDoc(doc(manager,'users','missing')));
 await deny(getDoc(doc(employee,'users','missing')));
 await deny(getDoc(doc(guest,'users','missing')));
 await pass(setDoc(doc(manager,'users','new-employee'),profile()));
 await pass(setDoc(doc(manager,'users','new-manager'),profile({role:'employer'})));
 await pass(setDoc(doc(db('legacy-manager'),'users','legacy-created'),profile({createdBy:'legacy-manager'})));
 await deny(setDoc(doc(employee,'users','bad-employee'),profile({createdBy:'employee'})));
 await deny(setDoc(doc(disabled,'users','bad-disabled'),profile({createdBy:'disabled'})));
 await deny(setDoc(doc(guest,'users','bad-guest'),profile()));
 await deny(setDoc(doc(manager,'users','bad-team'),profile({teamId:'B'})));
 await deny(setDoc(doc(manager,'users','bad-admin'),profile({role:'admin'})));
 await deny(setDoc(doc(manager,'users','bad-provider'),profile({role:'provider'})));
 await deny(setDoc(doc(manager,'users','bad-password'),profile({password:'Never store this'})));
 await deny(setDoc(doc(manager,'users','bad-owner'),profile({createdBy:'other'})));
 await deny(setDoc(doc(manager,'users','bad-name'),profile({firstName:''})));
 await deny(setDoc(doc(manager,'users','bad-identity'),profile({name:'Different name'})));
 await deny(updateDoc(doc(employee,'users','employee'),{role:'employer'}));
 await deny(updateDoc(doc(manager,'users','new-employee'),{role:'employer'}));
 await deny(updateDoc(doc(manager,'users','new-employee'),{teamId:'B'}));
 await deny(getDoc(doc(other,'users','new-employee')));
 await pass(getDoc(doc(db('new-employee'),'users','new-employee')));
 await pass(getDocs(query(collection(manager,'users'),where('teamId','==','A'))));
 await deny(getDocs(query(collection(manager,'users'),where('teamId','==','B'))));
 await deny(getDocs(collection(manager,'users')));
 // Provisioned manager/employee roles must match existing training rules.
 const scenario={teamId:'A',title:'Test',status:'draft'};
 await pass(setDoc(doc(db('new-manager'),'trainingScenarios','draft'),scenario));
 await deny(getDoc(doc(db('new-employee'),'trainingScenarios','draft')));
 await pass(updateDoc(doc(db('new-manager'),'trainingScenarios','draft'),{status:'published'}));
 await pass(getDoc(doc(db('new-employee'),'trainingScenarios','draft')));
 console.log(checks+' v20 assertions passed in the real Firestore rules emulator.');
} finally {await env.cleanup();}
