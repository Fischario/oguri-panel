// Encrypts the Steam password in the browser with the worker's public key
// (ECDH P-256 → HKDF-SHA256 → AES-256-GCM, bound to the account name). Only
// that worker can open it; Supabase only ever sees the sealed text.
// Format: v1.<ephemeral public key>.<iv>.<ciphertext+tag>, all base64.
const enc=new TextEncoder();
const b64=bytes=>{let s='';for(const b of new Uint8Array(bytes))s+=String.fromCharCode(b);return btoa(s);};
const unb64=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));

export async function sealSteamLogin({publicKey,accountName,password,sharedSecret=''},subtle=globalThis.crypto?.subtle){
  if(!subtle)throw new Error('Este navegador não tem criptografia segura (use HTTPS).');
  const raw=unb64(String(publicKey||''));
  if(raw.length!==65)throw new Error('O worker ainda não publicou a chave. Aguarde ele ficar online.');
  const worker=await subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const mine=await subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const shared=await subtle.deriveBits({name:'ECDH',public:worker},mine.privateKey,256);
  const hkdf=await subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
  const key=await subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(0),info:enc.encode('oguri-steam-box-v1')},
    hkdf,{name:'AES-GCM',length:256},false,['encrypt']);
  const iv=globalThis.crypto.getRandomValues(new Uint8Array(12));
  const body=enc.encode(JSON.stringify({p:String(password),s:String(sharedSecret||'')}));
  const sealed=await subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(String(accountName))},key,body);
  const epk=await subtle.exportKey('raw',mine.publicKey);
  return ['v1',b64(epk),b64(iv),b64(sealed)].join('.');
}

// Same rules as the SQL function oguri_steam_login_start.
export function steamLoginProblem({accountName,password}){
  if(!/^[A-Za-z0-9_]{3,64}$/.test(String(accountName||'')))return 'Usuário Steam: o nome de login (não o apelido), com letras, números ou _.';
  if(!password||String(password).length>128)return 'Digite a senha da Steam.';
  return '';
}
export const STEAM_STATUS={pending:['pending','Na fila'],working:['running','Entrando…'],needs_code:['warn','Aguardando você'],
  done:['done','Conectada'],error:['failed','Recusado'],cancelled:['','Cancelado']};
export const steamActive=status=>['pending','working','needs_code'].includes(status);
