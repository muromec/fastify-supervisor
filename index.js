import Fastify from "fastify";
import { exec } from 'node:child_process';

const fastify = Fastify();

const PORT = (Number(process.env.PORT) || 8080);
const WORKERS_COUNT = Number(process.env.WORKERS_COUNT) || 4;
const CONTROL_PORT = Number(process.env.CONTROL_PORT) || PORT + WORKERS_COUNT;

const WATCHER_TIMEOUT_MS = 5_000;

const SIGNAL = Symbol.for('SIGNAL');
const CHILD = Symbol.for('CHILD');

const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19];

function getTimerDelay() {
  const idx1 = Math.floor(Math.random() * PRIMES.length);
  const idx2 = Math.floor(Math.random() * PRIMES.length);
  return PRIMES[idx1] * 100 + (PRIMES[idx2] * 10);
}

function startWorker(port, shutdown) {
  const env = {
    PORT: port,
  };
  const ac = new AbortController();

  function callback(error) {
    console.warn('worker exited at port', port);
    worker.status = 'exited';
    shutdown();

  }

  const child = exec('npm run start:worker', {
    env,
    signal: ac.signal,
  }, callback);
  const worker = {
    port,
    status: 'starting',
    lastCheck: new Date(Date.now()),
    [SIGNAL]: ac,
    [CHILD]: child,
  };

  async function checkHealth() {
    try {
      const res = await fetch(`http://[::0]:${port}/health`);
      console.info('check health of', port, res.ok ? 'ok' : 'error', new Date(Date.now()));
      if (res.ok) {
        worker.status = 'running';
        worker.lastCheck = new Date(Date.now());
      } else {
        worker.status = 'failed';
        console.error('worker died at port', port);
        shutdown();
      }
    } catch (error) {
      worker.status = 'failed';
      console.error('worker check failed at port', port);
      shutdown();
    }
  }
  setTimeout(checkHealth, 1_000);
  setInterval(checkHealth, 5_000 + getTimerDelay());
  return worker;
}

function startWorkers() {
  const workers = [];
  function shutdown(code=1) {
    workers.forEach((worker) => {
      console.info('shutdown', worker.port, worker.status);
      try {
        worker[SIGNAL].abort();
      } catch (e) {
        console.error('failed to send abort signal to', worker.port);
      }
    });
    process.exit(code);
  }
  function watchDog() {
    console.info('watcher does the round');
    workers.forEach((worker) => {
      const lag = Date.now() - Number(worker.lastCheck);
      if (lag > WATCHER_TIMEOUT_MS * 3) {
        console.log('worker found to be laggy at port', worker.port, lag);
        shutdown(1);
      }
    });
  }
  for(let port = PORT; port < PORT + WORKERS_COUNT; port += 1) {
    workers.push(startWorker(port, shutdown));
  }
  process.on('SIGINT', () => {
    console.info('Received SIGINT. Shutting down');
    shutdown(0);
  });
  process.on('uncaughtException', (err) => {
    console.error('Uncaugh exception, terminating', err);
    shutdown(128);
  });
  process.on('unhandledRejection', (err) => {
    console.error('Unhandled rejection, terminating', err);
    shutdown(128);
  });
  setInterval(watchDog, WATCHER_TIMEOUT_MS);
  return workers;
}

async function start() {
  const workers = await startWorkers();

  fastify.get('/health', async function handler (request, reply) {
    return workers;
  })

  await fastify.listen({ port: CONTROL_PORT, host: "::0" });
}

start();
