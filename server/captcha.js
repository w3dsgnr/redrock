import { createChallenge, extractParams, verifySolution } from 'altcha-lib';
import { createHmac } from 'node:crypto';

const maximum = 80000;
function key(secret, id) {
  return createHmac('sha256', secret).update('inquiry-captcha:' + id).digest('hex');
}
export function issue(secret, id) {
  return createChallenge({ hmacKey: key(secret, id), expires: new Date(Date.now()+180000), maxNumber: maximum });
}
export async function validProof(proof, secret, id) {
  try {
    if (proof?.algorithm !== 'SHA-256' || typeof proof.salt !== 'string' ||
        !/^[a-f0-9]{24}\?expires=\d{10}&$/.test(proof.salt) ||
        !Number.isSafeInteger(proof.number) || proof.number < 0 || proof.number > maximum ||
        Number(extractParams(proof).expires)*1000 <= Date.now()) return false;
    return await verifySolution(proof, key(secret, id));
  } catch { return false; }
}
