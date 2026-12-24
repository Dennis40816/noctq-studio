// What Tailscale Serve is for a browser: HTTPS under a name of its own, handed on to the workbench with the Host as it came and a few headers more.
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

const der = (tag, ...parts) => {
  const body = Buffer.concat(parts.map(p => Buffer.from(p))), n = body.length;
  return Buffer.concat([Buffer.from([tag, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255])]), body]);
};

// A certificate for one test, made here and kept nowhere. The browser is told not to check who signed it.
function certificate(name) {
  const {privateKey, publicKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'});
  const oid = (...bytes) => der(0x06, bytes), signing = der(0x30, oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 4, 3, 2)); // ecdsa-with-SHA256
  const who = der(0x30, der(0x31, der(0x30, oid(0x55, 4, 3), der(0x0c, Buffer.from(name))))), day = ms => der(0x17, Buffer.from(new Date(Date.now() + ms).toISOString().replace(/[-:T]|\.\d+/g, '').slice(2)));
  const names = der(0xa3, der(0x30, der(0x30, oid(0x55, 0x1d, 0x11), der(0x04, der(0x30, der(0x82, Buffer.from(name)))))));
  const body = der(0x30, der(0xa0, der(0x02, [2])), der(0x02, [1]), signing, who, der(0x30, day(-864e5), day(864e5)), who, publicKey.export({type: 'spki', format: 'der'}), names);
  const whole = der(0x30, body, signing, der(0x03, [0], crypto.sign('sha256', body, privateKey)));
  return {key: privateKey.export({type: 'pkcs8', format: 'pem'}), cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`};
}

// flags: what the browser needs, so that this name leads here and nowhere else.
export async function serve(name, board) {
  const server = https.createServer(certificate(name), (req, res) => {
    const on = http.request({host: '127.0.0.1', port: board, method: req.method, path: req.url, headers: {...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'https', 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'somebody@example.com'}},
      back => { res.writeHead(back.statusCode, back.headers); back.pipe(res); });
    on.on('error', () => res.destroy()); res.on('close', () => on.destroy()); req.pipe(on);
  });
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  return {flags: [`--host-resolver-rules=MAP ${name}:443 127.0.0.1:${server.address().port} , MAP * ~NOTFOUND , EXCLUDE 127.0.0.1`, '--ignore-certificate-errors']};
}
