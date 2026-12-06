import { createCompanyQuoteStream } from '../research/company-quote-stream.mjs';

export const config = { path: '/api/market-stream' };
export default createCompanyQuoteStream();
