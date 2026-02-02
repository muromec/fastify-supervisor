import Fastify from "fastify";

const fastify = Fastify({ logger: true });

const PORT = Number(process.env.PORT) || 8081;

fastify.get('/health', async function handler (request, reply) {
  return { ok: true };
})


async function start() {
  await fastify.listen({ port: PORT, host: "::0" });
  console.info('started worker at port', PORT);
}

start();
