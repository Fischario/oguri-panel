import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {sealSteamLogin, steamLoginProblem, steamActive} from '../src/steam-box.js';

test('seal needs the worker key and never carries the password in clear', async () => {
  const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys();
  const box=await sealSteamLogin({publicKey:ecdh.getPublicKey('base64'),accountName:'meu_login',password:'segredo123'});
  assert.match(box,/^v1(\.[A-Za-z0-9+/=]+){3}$/);
  assert.ok(!box.includes('segredo123'));
  await assert.rejects(sealSteamLogin({publicKey:'',accountName:'meu_login',password:'x'}),/chave/);
});
test('login form rules match the SQL function', () => {
  assert.equal(steamLoginProblem({accountName:'meu_login',password:'x'}),'');
  assert.match(steamLoginProblem({accountName:'Meu Apelido!',password:'x'}),/nome de login/);
  assert.match(steamLoginProblem({accountName:'meu_login',password:''}),/senha/);
  assert.equal(steamActive('needs_code'),true);assert.equal(steamActive('done'),false);
});
