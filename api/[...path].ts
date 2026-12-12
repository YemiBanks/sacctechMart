import { createApiApp } from '../server/app';

// Disable Vercel's default body parser so express.raw() (Paystack webhook)
// and express.json() inside createApiApp() work identically to standalone Express.
export const config = {
  api: {
    bodyParser: false,
  },
};

const app = createApiApp();

export default app;
