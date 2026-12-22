import { serve } from "./serve.ts";

const server = serve(Number(process.env.LOOPWATCH_PORT ?? 4600));

console.log(`LoopWatch server listening on ${server.url}`);
