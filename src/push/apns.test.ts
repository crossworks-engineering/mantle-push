// The APNs client against a local HTTP/2 server that answers as Apple does. A
// real push needs the live key, so this is the check that a new Bun still sends.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http2 from 'node:http2';
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApnsProvider } from './apns.ts';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const keyP8 = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;

function validToken(authorization: unknown): boolean {
  const [header, claims, signature] = String(authorization).replace('bearer ', '').split('.');
  return verify(
    'SHA256',
    Buffer.from(`${header}.${claims}`),
    { key: createPublicKey(privateKey), dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature ?? '', 'base64url'),
  );
}

test('apns: a push, dead tokens, and a new connection after a cut one', async () => {
  let connections = 0;
  const seen: { topic: unknown; body: string }[] = [];
  const server = http2.createServer();
  server.on('session', () => connections++);
  server.on('stream', (stream, headers) => {
    const session = stream.session;
    let body = '';
    stream.on('error', () => {});
    stream.on('data', (chunk) => (body += chunk));
    stream.on('end', () => {
      const answer = (status: number, reason?: string) => {
        stream.respond({ ':status': status });
        stream.end(reason ? JSON.stringify({ reason }) : undefined);
      };
      if (!validToken(headers.authorization)) return answer(403, 'InvalidProviderToken');
      switch (headers[':path']) {
        case '/3/device/bad':
          return answer(400, 'BadDeviceToken');
        case '/3/device/gone':
          return answer(410, 'Unregistered');
        case '/3/device/cut':
          return session?.destroy();
        default:
          seen.push({ topic: headers['apns-topic'], body });
          return answer(200);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const apns = createApnsProvider({
    topic: 'test.topic',
    keyId: 'KEY',
    teamId: 'TEAM',
    keyP8,
    production: false,
    host: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
  const send = (osPushToken: string) =>
    apns.send({ platform: 'ios', osPushToken }, { ciphertext: 'c2VhbGVk', priority: 'high' });

  try {
    assert.deepEqual(await send('phone'), { ok: true });
    assert.equal(seen[0]?.topic, 'test.topic');
    assert.equal(JSON.parse(seen[0]?.body ?? '{}').ct, 'c2VhbGVk');

    assert.deepEqual(await send('bad'), { ok: false, status: 400, reason: 'BadDeviceToken', unregistered: true });
    assert.deepEqual(await send('gone'), { ok: false, status: 410, reason: 'Unregistered', unregistered: true });
    assert.equal(connections, 1);

    assert.equal((await send('cut')).ok, false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(await send('phone'), { ok: true });
    assert.equal(connections, 2);
  } finally {
    await apns.close();
    server.close();
  }
});
