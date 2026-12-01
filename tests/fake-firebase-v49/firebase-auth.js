const U=()=>window.__USER?{...window.__USER,getIdToken:async()=>"tok"}:null;
export function getAuth(){return {get currentUser(){return U()}}}
export function onAuthStateChanged(a,cb){setTimeout(()=>cb(U()),0);return()=>{}}
export const signOut=async()=>{};
export class GoogleAuthProvider{setCustomParameters(){}}
export const signInWithPopup=async()=>({}); export const signInWithEmailAndPassword=async()=>{if(window.__FAIL_PW){const e=new Error("bad credentials");e.code="auth/invalid-credential";throw e}return{user:U()}}; export const signInWithCustomToken=async()=>({user:U()});
export const setPersistence=async()=>{}; export const browserLocalPersistence={}; export const sendPasswordResetEmail=async()=>{};
export const browserSessionPersistence={}; export const inMemoryPersistence={}; export const updateProfile=async()=>{}; export const createUserWithEmailAndPassword=async()=>({}); export const signInAnonymously=async()=>({});
export const signInWithCredential=async()=>({});
