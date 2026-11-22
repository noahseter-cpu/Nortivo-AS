import { createHostedOperations } from '../korvnt-terminal/hosted.mjs';

const operations=createHostedOperations();
// Keep original rawUrl/Host/Origin: authorization must use the public request,
// including when the master wrapper dispatches an internally rewritten path.
export const handler=event=>operations.handle(event);
