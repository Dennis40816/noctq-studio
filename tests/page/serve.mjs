// What Tailscale Serve is for a browser: HTTPS with HTTP/2 under a name of its own, handed on to the workbench with the Host as it came and a few headers more.
// This follows ipn/ipnlocal/serve.go of Tailscale 1.106. A workbench that does not answer is a 502 without a word.
import crypto from 'node:crypto';
import http from 'node:http';
import http2 from 'node:http2';

const der = (tag, ...parts) => {
  const body = Buffer.concat(parts.map(p => Buffer.from(p))), n = body.length;
  return Buffer.concat([Buffer.from([tag, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255])]), body]);
};

// A certificate for one test, made here and kept nowhere. The browser takes it for a good one, by its key. Without any check of certificates it would not keep a single picture in its cache.
function certificate(name) {
  const {privateKey, publicKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'});
  const spki = publicKey.export({type: 'spki', format: 'der'}), oid = (...bytes) => der(0x06, bytes), signing = der(0x30, oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 4, 3, 2)); // ecdsa-with-SHA256
  const who = der(0x30, der(0x31, der(0x30, oid(0x55, 4, 3), der(0x0c, Buffer.from(name))))), day = ms => der(0x17, Buffer.from(new Date(Date.now() + ms).toISOString().replace(/[-:T]|\.\d+/g, '').slice(2)));
  const names = der(0xa3, der(0x30, der(0x30, oid(0x55, 0x1d, 0x11), der(0x04, der(0x30, der(0x82, Buffer.from(name)))))));
  const body = der(0x30, der(0xa0, der(0x02, [2])), der(0x02, [1]), signing, who, der(0x30, day(-864e5), day(864e5)), who, spki, names);
  const whole = der(0x30, body, signing, der(0x03, [0], crypto.sign('sha256', body, privateKey)));
  return {pin: crypto.createHash('sha256').update(spki).digest('base64'), key: privateKey.export({type: 'pkcs8', format: 'pem'}), cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`};
}

// flags: what the browser needs, so that this name leads here and nowhere else. cut() is a phone that has lost its network, until join(). lose() takes the next answer to such a request away, after the workbench has done it.
export async function serve(name, board) {
  const lines = new Set(), {pin, ...paper} = certificate(name); let away = false, lost = null;
  const server = http2.createSecureServer({...paper, allowHTTP1: true}, (req, res) => {
    const sent = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !key.startsWith(':') && key !== 'connection')), host = req.headers[':authority'] ?? req.headers.host;
    const on = http.request({host: '127.0.0.1', port: board, method: req.method, path: req.url, headers: {...sent, host, 'x-forwarded-host': host, 'x-forwarded-proto': 'https', 'x-forwarded-for': '100.64.0.9',
      'tailscale-user-login': 'somebody@example.com', 'tailscale-user-name': 'Some Body', 'tailscale-user-profile-pic': 'https://example.com/me.png', 'tailscale-headers-info': 'https://tailscale.com/s/serve-headers'}},
      back => { if (lost === req.method + ' ' + req.url) { lost = null; back.resume(); return res.stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR); }
        res.writeHead(back.statusCode, Object.fromEntries(Object.entries(back.headers).filter(([key]) => !['connection', 'keep-alive', 'transfer-encoding'].includes(key)))); back.pipe(res); });
    on.on('error', () => { if (res.headersSent) res.stream ? res.stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR) : res.destroy(); else res.writeHead(502).end(); });
    res.on('close', () => on.destroy()); res.on('error', () => { }); req.pipe(on);
  });
  server.on('connection', line => { if (away) return line.destroy(); lines.add(line); line.on('close', () => lines.delete(line)); line.on('error', () => { }); }); server.on('sessionError', () => { });
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  return {url: `https://${name}/`, cut() { away = true; for (const line of lines) line.destroy(); }, join() { away = false; }, lose(what) { lost = what; },
    flags: [`--host-resolver-rules=MAP ${name}:443 127.0.0.1:${server.address().port} , MAP * ~NOTFOUND , EXCLUDE 127.0.0.1`, '--ignore-certificate-errors-spki-list=' + pin]};
}
