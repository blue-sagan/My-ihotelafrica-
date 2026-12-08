import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const python = process.platform === 'win32' ? 'python' : 'python3';

test('Android and Windows app packages open the current iHotel site root', () => {
  const script = String.raw`
import hashlib, pathlib, struct, zipfile, zlib

root = pathlib.Path.cwd()
url = b'https://ihotel.melyqratech.site/'
old = b'https://ihotel.netlify.app/app.html'
with zipfile.ZipFile(root / 'downloads/ihotel-preview.apk') as apk:
    dex = apk.read('classes.dex')
assert url in dex, 'Android DEX does not contain the current site-root URL'
assert old not in dex, 'Android DEX still contains the previous URL'
assert any(n.upper().startswith('META-INF/') and n.upper().endswith('.RSA') for n in apk.namelist()), 'Android APK has no JAR signature'
assert any(n.upper().startswith('META-INF/') and n.upper().endswith('.SF') for n in apk.namelist()), 'Android APK has no signature manifest'
assert struct.unpack_from('<I', dex, 8)[0] == zlib.adler32(dex[12:]) & 0xffffffff, 'DEX Adler-32 is invalid'
assert dex[12:32] == hashlib.sha1(dex[32:]).digest(), 'DEX SHA-1 is invalid'

windows = (root / 'downloads/ihotel-windows-preview.exe').read_bytes()
assert windows[:2] == b'MZ', 'Windows launcher is not a PE executable'
assert url.decode('ascii').encode('utf-16le') in windows, 'Windows launcher does not contain the current site-root URL'
assert old.decode('ascii').encode('utf-16le') not in windows, 'Windows launcher still contains the previous URL'
`;
  const result = spawnSync(python, ['-c', script], { encoding: 'utf8' });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
