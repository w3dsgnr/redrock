import { createIntakeHandler } from '../server/intake.js';

let handler;

export default {
  fetch(request) {
    handler ??= createIntakeHandler('vercel', process.env);
    return handler.fetch(request);
  },
};
