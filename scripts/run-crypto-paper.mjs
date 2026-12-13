import { createSupabaseStore } from '../netlify/terminal/store.mjs';
import { startCryptoClock } from '../netlify/product/crypto-paper.mjs';

// Run as a separate process. This entry never initializes a broker.
const env=process.env;
if (env.PRODUCT_ENABLED!=='true'||env.PRODUCT_CRYPTO_FEED!=='coinbase'||!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)
  throw Error('Configure the paper worker and data provider before startup.');
const {product:store}=createSupabaseStore(env);
const stop=startCryptoClock({store,env},failed=>console.error('Paper simulations pending retry',failed));
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,stop);
