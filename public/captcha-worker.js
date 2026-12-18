import { solveChallenge } from './vendor/altcha/index.js';
self.onmessage = async ({ data }) => {
  const { challenge, salt, maxnumber } = data;
  const result = await solveChallenge(challenge, salt, 'SHA-256', maxnumber).promise;
  self.postMessage(result?.number);
};
