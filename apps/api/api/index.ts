// Vercel Serverless Function entrypoint — delegates to pre-compiled NestJS app in dist/vercel.js
// (compiled by `nest build` with emitDecoratorMetadata preserved).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const handler = require('../dist/vercel').default;

export default handler;
